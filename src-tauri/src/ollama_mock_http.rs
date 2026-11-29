//! Serveur HTTP minimal pour tests d'intégration Ollama (reqwest réel, sans crate HTTP supplémentaire).
#![cfg(test)]

use serde_json::{json, Value};
use std::io;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;

#[derive(Debug, Clone)]
pub struct ChatExpectation {
    pub assistant: String,
    pub stream_chunks: Vec<String>,
    pub http_status: u16,
    pub error_body: String,
}

impl Default for ChatExpectation {
    fn default() -> Self {
        Self {
            assistant: "réponse mock".into(),
            stream_chunks: vec![],
            http_status: 200,
            error_body: String::new(),
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct MockOllamaConfig {
    pub chat: ChatExpectation,
    pub show_context_length: u32,
    pub embed_batch_404: bool,
    pub embed_dim: usize,
}

#[derive(Debug, Clone)]
pub struct CapturedRequest {
    pub method: String,
    pub path: String,
    pub body: Value,
}

struct Shared {
    config: Mutex<MockOllamaConfig>,
    requests: Mutex<Vec<CapturedRequest>>,
}

pub struct MockOllama {
    pub base_url: String,
    inner: Arc<Shared>,
    _task: JoinHandle<()>,
}

impl MockOllama {
    pub async fn start(config: MockOllamaConfig) -> io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let base_url = format!("http://{addr}");
        let inner = Arc::new(Shared {
            config: Mutex::new(config),
            requests: Mutex::new(Vec::new()),
        });
        let task_inner = Arc::clone(&inner);
        let task = tokio::spawn(async move {
            loop {
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                let conn = Arc::clone(&task_inner);
                tokio::spawn(async move {
                    let _ = handle_conn(stream, conn).await;
                });
            }
        });
        Ok(Self {
            base_url,
            inner,
            _task: task,
        })
    }

    pub fn requests(&self) -> Vec<CapturedRequest> {
        self.inner
            .requests
            .lock()
            .expect("mock requests")
            .clone()
    }

    pub fn set_config(&self, config: MockOllamaConfig) {
        *self.inner.config.lock().expect("mock config") = config;
    }
}

async fn handle_conn(mut stream: TcpStream, shared: Arc<Shared>) -> io::Result<()> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
        if buf.len() > 65536 {
            break;
        }
    }

    let header_end = buf
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|i| i + 4)
        .unwrap_or(buf.len());
    let headers = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let first_line = headers.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("GET").to_string();
    let path = parts.next().unwrap_or("/").to_string();

    let content_len = headers
        .lines()
        .find_map(|l| {
            let (k, v) = l.split_once(':')?;
            if k.trim().eq_ignore_ascii_case("content-length") {
                v.trim().parse::<usize>().ok()
            } else {
                None
            }
        })
        .unwrap_or(0);

    let mut body_bytes = buf[header_end..].to_vec();
    while body_bytes.len() < content_len {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        body_bytes.extend_from_slice(&chunk[..n]);
    }
    let body_str = String::from_utf8_lossy(&body_bytes[..content_len.min(body_bytes.len())]);
    let body_json: Value = serde_json::from_str(body_str.trim()).unwrap_or(json!({}));

    shared.requests.lock().expect("mock requests").push(CapturedRequest {
        method: method.clone(),
        path: path.clone(),
        body: body_json.clone(),
    });

    let cfg = shared.config.lock().expect("mock config").clone();

    if path == "/api/chat" {
        handle_chat(&mut stream, &cfg.chat, &body_json).await?;
    } else if path == "/api/show" {
        let response = json!({
            "modelfile": "",
            "parameters": format!("num_ctx {}", cfg.show_context_length.max(8192)),
            "model_info": {
                "general.context_length": cfg.show_context_length.max(8192),
            }
        });
        write_json_response(&mut stream, 200, &response).await?;
    } else if path == "/api/embed" {
        if cfg.embed_batch_404 {
            write_raw_response(
                &mut stream,
                404,
                "application/json",
                r#"{"error":"not found"}"#,
            )
            .await?;
        } else {
            let inputs = body_json
                .get("input")
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(1);
            let dim = cfg.embed_dim.max(2);
            let row: Vec<f32> = (0..dim).map(|i| i as f32 * 0.01).collect();
            let embeddings: Vec<Vec<f32>> = (0..inputs).map(|_| row.clone()).collect();
            write_json_response(&mut stream, 200, &json!({ "embeddings": embeddings })).await?;
        }
    } else if path == "/api/embeddings" {
        let dim = cfg.embed_dim.max(2);
        let embedding: Vec<f32> = (0..dim).map(|i| (i + 1) as f32 * 0.1).collect();
        write_json_response(
            &mut stream,
            200,
            &json!({ "embedding": embedding }),
        )
        .await?;
    } else {
        write_raw_response(&mut stream, 404, "text/plain", "not found").await?;
    }

    Ok(())
}

async fn handle_chat(
    stream: &mut TcpStream,
    chat: &ChatExpectation,
    body: &Value,
) -> io::Result<()> {
    if chat.http_status != 200 {
        write_raw_response(stream, chat.http_status, "application/json", &chat.error_body).await?;
        return Ok(());
    }

    let stream_req = body.get("stream").and_then(|v| v.as_bool()).unwrap_or(false);
    if stream_req {
        let chunks = if chat.stream_chunks.is_empty() {
            vec![chat.assistant.clone()]
        } else {
            chat.stream_chunks.clone()
        };
        if chunks.len() > 1 {
            write_stream_headers(stream, 200, "application/x-ndjson").await?;
            for (i, piece) in chunks.iter().enumerate() {
                let line = json!({
                    "model": "mock",
                    "message": { "role": "assistant", "content": piece },
                    "done": i + 1 == chunks.len(),
                });
                let payload = format!("{}\n", line);
                write_chunk(stream, payload.as_bytes()).await?;
                if i + 1 < chunks.len() {
                    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                }
            }
            stream.write_all(b"0\r\n\r\n").await?;
            stream.flush().await?;
            return Ok(());
        }
        let mut body = String::new();
        for (i, piece) in chunks.iter().enumerate() {
            let line = json!({
                "model": "mock",
                "message": { "role": "assistant", "content": piece },
                "done": i + 1 == chunks.len(),
            });
            body.push_str(&line.to_string());
            body.push('\n');
        }
        write_raw_response(stream, 200, "application/x-ndjson", &body).await
    } else {
        let response = json!({
            "model": "mock",
            "message": {
                "role": "assistant",
                "content": chat.assistant,
            },
            "done": true,
        });
        write_json_response(stream, 200, &response).await
    }
}

async fn write_json_response(stream: &mut TcpStream, status: u16, value: &Value) -> io::Result<()> {
    let body = value.to_string();
    write_raw_response(stream, status, "application/json", &body).await
}

async fn write_stream_headers(stream: &mut TcpStream, status: u16, content_type: &str) -> io::Result<()> {
    let response = format!(
        "HTTP/1.1 {status} OK\r\nContent-Type: {content_type}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(response.as_bytes()).await?;
    stream.flush().await?;
    Ok(())
}

async fn write_chunk(stream: &mut TcpStream, data: &[u8]) -> io::Result<()> {
    stream
        .write_all(format!("{:x}\r\n", data.len()).as_bytes())
        .await?;
    stream.write_all(data).await?;
    stream.write_all(b"\r\n").await?;
    stream.flush().await?;
    Ok(())
}

async fn write_raw_response(
    stream: &mut TcpStream,
    status: u16,
    content_type: &str,
    body: &str,
) -> io::Result<()> {
    let reason = if status == 200 {
        "OK"
    } else if status == 404 {
        "Not Found"
    } else {
        "Error"
    };
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await?;
    stream.flush().await?;
    Ok(())
}