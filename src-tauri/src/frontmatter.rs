//! Extraction minimale du corps d'une note (hors bloc YAML `---` en tête de document).

/// Retire le frontmatter YAML lorsqu'il est en tout début de document (BOM UTF-8 optionnel).
pub fn strip_yaml_frontmatter(content: &str) -> String {
    let (body, has_fm) = note_body_split(content);
    if has_fm {
        body.trim_start().to_string()
    } else {
        content.to_string()
    }
}

/// Corps après le frontmatter, et indicateur de présence d'un bloc YAML valide.
pub(crate) fn note_body_split(content: &str) -> (String, bool) {
    let (bom, tail) = strip_bom(content);
    if !tail.starts_with("---") {
        return (content.to_string(), false);
    }
    let mut after_open = 3usize;
    if tail.starts_with("---\r\n") {
        after_open = 5;
    } else if tail.starts_with("---\n") {
        after_open = 4;
    } else if tail.len() <= 3 {
        return (content.to_string(), false);
    }

    let rest = &tail[after_open..];
    if let Some(rel_close) = find_closing_fence(rest) {
        let close_len = fence_token_len(&rest[rel_close..]);
        let mut body_start = bom + after_open + rel_close + close_len;
        while body_start < content.len() {
            let b = content.as_bytes()[body_start];
            if b == b'\n' {
                body_start += 1;
                continue;
            }
            if b == b'\r' {
                body_start += 1;
                if body_start < content.len() && content.as_bytes()[body_start] == b'\n' {
                    body_start += 1;
                }
                continue;
            }
            break;
        }
        return (content[body_start..].to_string(), true);
    }
    (content.to_string(), false)
}

fn strip_bom<'a>(content: &'a str) -> (usize, &'a str) {
    if content.starts_with('\u{feff}') {
        (3, &content[3..])
    } else {
        (0, content)
    }
}

fn find_closing_fence(rest: &str) -> Option<usize> {
    let bytes = rest.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if i == 0 || bytes[i - 1] == b'\n' {
            if rest[i..].starts_with("---") {
                let after = i + 3;
                if after == bytes.len() {
                    return Some(i);
                }
                if rest[after..].starts_with("\r\n") || rest[after..].starts_with('\n') {
                    return Some(i);
                }
            }
        }
        i += 1;
    }
    None
}

fn fence_token_len(rest: &str) -> usize {
    if rest.starts_with("---\r\n") {
        5
    } else if rest.starts_with("---\n") {
        4
    } else {
        3
    }
}

#[cfg(test)]
mod tests {
    use super::strip_yaml_frontmatter;

    #[test]
    fn strip_respects_bom_and_crlf() {
        let md = "\u{feff}---\r\ntitle: x\r\n---\r\n\r\n# Corps\r\n";
        assert_eq!(strip_yaml_frontmatter(md), "# Corps\r\n");
    }

    #[test]
    fn horizontal_rule_in_body_is_not_frontmatter() {
        let md = "---\ntitle: T\n---\n\n# Hi\n\n---\n";
        assert_eq!(strip_yaml_frontmatter(md), "# Hi\n\n---\n");
    }
}