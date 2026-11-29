//! Préfixes nomic-embed et appels batch `/api/embed` (fallback `/api/embeddings`).

use std::sync::atomic::{AtomicBool, Ordering};

pub const EMBED_BATCH_SIZE: usize = 24;

static PREFER_BATCH_EMBED: AtomicBool = AtomicBool::new(true);

#[cfg(test)]
pub fn reset_embed_api_probe() {
    PREFER_BATCH_EMBED.store(true, Ordering::Relaxed);
}

pub fn is_nomic_embed_model(model: &str) -> bool {
    let m = model.to_ascii_lowercase();
    m.starts_with("nomic-embed") || m.contains("nomic-embed")
}

/// Préfixe conforme nomic-embed-text pour documents ou requêtes de recherche.
pub fn prefix_for_embed(model: &str, text: &str, is_query: bool) -> String {
    if is_nomic_embed_model(model) {
        if is_query {
            format!("search_query: {text}")
        } else {
            format!("search_document: {text}")
        }
    } else {
        text.to_string()
    }
}

fn parse_embedding_array(value: &serde_json::Value) -> Option<Vec<f32>> {
    let emb: Vec<f32> = value
        .as_array()?
        .iter()
        .filter_map(|v| v.as_f64().map(|f| f as f32))
        .collect();
    if emb.is_empty() {
        None
    } else {
        Some(emb)
    }
}

fn parse_single_embedding(json: &serde_json::Value) -> Result<Vec<f32>, String> {
    if let Some(arr) = json.get("embedding").and_then(parse_embedding_array) {
        return Ok(arr);
    }
    if let Some(arr) = json
        .get("embeddings")
        .and_then(|v| v.as_array())
        .and_then(|rows| rows.first())
        .and_then(parse_embedding_array)
    {
        return Ok(arr);
    }
    Err("Réponse embeddings invalide".into())
}

async fn embed_one_legacy(
    client: &reqwest::Client,
    host: &str,
    model: &str,
    text: &str,
) -> Result<Vec<f32>, String> {
    let response = client
        .post(format!("{host}/api/embeddings"))
        .json(&serde_json::json!({
            "model": model,
            "prompt": text,
        }))
        .send()
        .await
        .map_err(|e| format!("Ollama embeddings inaccessible : {e}"))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!(
            "Embeddings échoués ({status}). Tirez le modèle `{model}` dans Réglages. {body}"
        ));
    }

    let json: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    parse_single_embedding(&json)
}

async fn embed_batch_api(
    client: &reqwest::Client,
    host: &str,
    model: &str,
    texts: &[String],
) -> Result<Vec<Vec<f32>>, String> {
    let response = client
        .post(format!("{host}/api/embed"))
        .json(&serde_json::json!({
            "model": model,
            "input": texts,
        }))
        .send()
        .await
        .map_err(|e| format!("Ollama embed inaccessible : {e}"))?;

    let status = response.status();
    if status.as_u16() == 404 || status.as_u16() == 405 {
        PREFER_BATCH_EMBED.store(false, Ordering::Relaxed);
        return Err("batch unsupported".into());
    }

    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!(
            "Embeddings batch échoués ({status}). {body}"
        ));
    }

    let json: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    let rows = json
        .get("embeddings")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Réponse embed batch invalide".to_string())?;

    if rows.len() != texts.len() {
        return Err("Réponse embed batch : taille incorrecte".into());
    }

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let emb = parse_embedding_array(row).ok_or_else(|| "Vecteur vide".to_string())?;
        out.push(emb);
    }
    Ok(out)
}

pub async fn embed_text(
    client: &reqwest::Client,
    model: &str,
    text: &str,
    is_query: bool,
) -> Result<Vec<f32>, String> {
    let host = crate::commands::config::host_url();
    embed_text_with_host(client, &host, model, text, is_query).await
}

pub(crate) async fn embed_text_with_host(
    client: &reqwest::Client,
    host: &str,
    model: &str,
    text: &str,
    is_query: bool,
) -> Result<Vec<f32>, String> {
    let host = host.trim_end_matches('/');
    let payload = prefix_for_embed(model, text, is_query);
    if PREFER_BATCH_EMBED.load(Ordering::Relaxed) {
        if let Ok(mut batch) = embed_batch_api(client, host, model, &[payload.clone()]).await {
            if let Some(one) = batch.pop() {
                return Ok(one);
            }
        }
    }
    embed_one_legacy(client, host, model, &payload).await
}

pub async fn embed_texts_batched(
    client: &reqwest::Client,
    model: &str,
    texts: &[String],
) -> Result<Vec<Vec<f32>>, String> {
    if texts.is_empty() {
        return Ok(vec![]);
    }

    let host = crate::commands::config::host_url();
    let mut all = Vec::with_capacity(texts.len());
    let mut start = 0;

    while start < texts.len() {
        let end = (start + EMBED_BATCH_SIZE).min(texts.len());
        let slice = &texts[start..end];

        if PREFER_BATCH_EMBED.load(Ordering::Relaxed) {
            match embed_batch_api(client, &host, model, slice).await {
                Ok(batch) => {
                    all.extend(batch);
                    start = end;
                    continue;
                }
                Err(e) if e == "batch unsupported" => {}
                Err(e) => return Err(e),
            }
        }

        for text in slice {
            let emb = embed_one_legacy(client, &host, model, text).await?;
            all.push(emb);
        }
        start = end;
    }

    Ok(all)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nomic_prefixes_document_and_query() {
        assert_eq!(
            prefix_for_embed("nomic-embed-text", "bonjour", false),
            "search_document: bonjour"
        );
        assert_eq!(
            prefix_for_embed("nomic-embed-text", "question", true),
            "search_query: question"
        );
    }

    #[test]
    fn other_models_unprefixed() {
        assert_eq!(
            prefix_for_embed("mxbai-embed-large", "x", false),
            "x"
        );
        assert_eq!(prefix_for_embed("llama3.2", "x", true), "x");
    }

    #[test]
    fn detects_nomic_family() {
        assert!(is_nomic_embed_model("nomic-embed-text"));
        assert!(is_nomic_embed_model("Nomic-Embed-text-v1"));
        assert!(!is_nomic_embed_model("snowflake-arctic-embed"));
    }

    #[tokio::test]
    async fn mock_embed_batch_uses_nomic_prefixes() {
        use crate::ollama_mock_http::{MockOllama, MockOllamaConfig};

        reset_embed_api_probe();
        let server = MockOllama::start(MockOllamaConfig {
            embed_dim: 4,
            ..MockOllamaConfig::default()
        })
        .await
        .expect("mock");

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(5))
            .build()
            .unwrap();
        let model = "nomic-embed-text";
        let emb = embed_text_with_host(&client, &server.base_url, model, "bonjour", false)
            .await
            .expect("doc embed");
        assert_eq!(emb.len(), 4);

        let reqs = server.requests();
        let embed_req = reqs.iter().find(|r| r.path == "/api/embed").expect("batch embed");
        let input = embed_req.body["input"].as_array().expect("input array");
        assert!(input[0].as_str().unwrap().starts_with("search_document:"));

        let _ = embed_text_with_host(&client, &server.base_url, model, "question", true)
            .await
            .expect("query embed");
        let embed2 = server
            .requests()
            .into_iter()
            .filter(|r| r.path == "/api/embed")
            .last()
            .expect("second batch");
        let input2 = embed2.body["input"].as_array().unwrap();
        assert!(input2[0].as_str().unwrap().starts_with("search_query:"));
    }

    #[tokio::test]
    async fn mock_embed_falls_back_to_legacy_on_404() {
        use crate::ollama_mock_http::{MockOllama, MockOllamaConfig};

        reset_embed_api_probe();
        let server = MockOllama::start(MockOllamaConfig {
            embed_batch_404: true,
            embed_dim: 3,
            ..MockOllamaConfig::default()
        })
        .await
        .expect("mock");

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(5))
            .build()
            .unwrap();

        let emb = embed_text_with_host(
            &client,
            &server.base_url,
            "nomic-embed-text",
            "doc",
            false,
        )
        .await
        .expect("legacy fallback");
        assert_eq!(emb.len(), 3);

        let captured = server.requests();
        let paths: Vec<_> = captured.iter().map(|r| r.path.as_str()).collect();
        assert!(paths.contains(&"/api/embed"));
        assert!(paths.contains(&"/api/embeddings"));
    }
}