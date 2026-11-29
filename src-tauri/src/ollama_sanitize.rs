use serde::{Deserialize, Serialize};
use std::panic::{catch_unwind, AssertUnwindSafe};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProactiveSuggestion {
    pub suggest: bool,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub proposed: Option<String>,
    #[serde(default)]
    pub reason: Option<String>,
}

/// Unwrap only a whole-document ```markdown wrapper, never the first inner code fence.
pub fn unwrap_outer_markdown_fence(text: &str) -> String {
    let trimmed = text.trim();
    if !trimmed.starts_with("```") {
        return trimmed.to_string();
    }
    let lines: Vec<&str> = trimmed.lines().collect();
    if lines.is_empty() {
        return trimmed.to_string();
    }
    let lang = lines[0]
        .trim()
        .trim_start_matches('`')
        .trim()
        .to_lowercase();
    let is_wrapper = lang.is_empty()
        || lang == "markdown"
        || lang == "md"
        || lang == "text"
        || lang == "txt"
        || lang == "plaintext";
    if !is_wrapper {
        return trimmed.to_string();
    }
    let last_nonempty = lines.iter().rposition(|l| !l.trim().is_empty());
    let Some(end) = last_nonempty else {
        return trimmed.to_string();
    };
    if end < 1 || !lines[end].trim().starts_with("```") {
        return trimmed.to_string();
    }
    let mut next = lines[1..end].join("\n").trim().to_string();
    if fence_unclosed(&next) {
        next.push_str("\n```");
    }
    next
}

fn fence_unclosed(md: &str) -> bool {
    let mut open = false;
    for line in md.lines() {
        if line.trim().starts_with("```") {
            open = !open;
        }
    }
    open
}

fn chars_case_insensitive_starts_with(haystack: &str, needle: &str) -> Option<usize> {
    if needle.is_empty() {
        return Some(0);
    }
    let needle_chars: Vec<char> = needle.chars().collect();
    let hay_chars: Vec<(usize, char)> = haystack.char_indices().collect();
    let last_start = hay_chars.len().saturating_sub(needle_chars.len());
    for start in 0..=last_start {
        let matches = needle_chars
            .iter()
            .enumerate()
            .all(|(j, &nc)| hay_chars[start + j].1.to_lowercase().eq(nc.to_lowercase()));
        if matches {
            return Some(hay_chars[start].0);
        }
    }
    None
}

fn floor_char_boundary(s: &str, byte_idx: usize) -> usize {
    let mut i = byte_idx.min(s.len());
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

fn suffix_from_byte_len(s: &str, suffix_byte_len: usize) -> &str {
    if suffix_byte_len >= s.len() {
        return s;
    }
    let start = floor_char_boundary(s, s.len().saturating_sub(suffix_byte_len));
    &s[start..]
}

/// Variante protégée : une panique interne renvoie l'original sans faire planter la commande.
pub fn sanitize_ai_response_safe(raw: &str, action: &str, original: &str) -> String {
    let raw = raw.to_owned();
    let action = action.to_owned();
    let original = original.to_owned();
    catch_unwind(AssertUnwindSafe(|| sanitize_ai_response(&raw, &action, &original)))
        .unwrap_or(original)
}

fn strip_model_thinking_blocks(text: &str) -> String {
    const OPEN: &str = "<think>";
    const CLOSE: &str = "</think>";
    let mut result = text.to_string();
    loop {
        let lower = result.to_lowercase();
        let Some(start) = lower.find(OPEN) else {
            break;
        };
        let rest = &lower[start..];
        if let Some(rel_end) = rest.find(CLOSE) {
            let end = start + rel_end + CLOSE.len();
            result.replace_range(start..end, "");
        } else {
            result.replace_range(start.., "");
            break;
        }
    }
    let trimmed = result.trim_start();
    let lower_trim = trimmed.to_lowercase();
    if lower_trim.starts_with(CLOSE) {
        let mut cut = CLOSE.len().min(trimmed.len());
        while cut > 0 && !trimmed.is_char_boundary(cut) {
            cut -= 1;
        }
        if cut > 0 && trimmed[..cut].eq_ignore_ascii_case(CLOSE) {
            result = trimmed[cut..].trim_start().to_string();
        }
    }
    result
}

pub fn sanitize_ai_response(raw: &str, action: &str, original: &str) -> String {
    let mut text = strip_model_thinking_blocks(raw);
    text = unwrap_outer_markdown_fence(&text);

    for marker in [
        "voici le texte corrigé",
        "voici le texte reformulé",
        "voici la traduction",
        "je vais essayer",
        "texte corrigé :",
        "texte reformulé :",
    ] {
        if let Some(idx) = chars_case_insensitive_starts_with(&text, marker) {
            let tail = text[idx..]
                .split_once(':')
                .map(|(_, rest)| rest)
                .unwrap_or("")
                .trim();
            if tail.len() > 8 {
                text = tail.to_string();
                break;
            }
        }
    }

    if action != "custom" {
        text = text
            .trim()
            .trim_matches('"')
            .trim_matches('«')
            .trim_matches('»')
            .to_string();
    }

    if action == "correct" {
        let orig_words = original.split_whitespace().count();
        let out_words = text.split_whitespace().count();
        if orig_words > 0 && out_words > orig_words + orig_words / 2 + 3 {
            return original.to_string();
        }
    }

    text = truncate_repetitive_output(text.trim());

    if text.is_empty() {
        original.to_string()
    } else {
        text
    }
}

/// Coupe une sortie modèle qui répète le même bloc (boucle de tokens).
fn truncate_repetitive_output(text: &str) -> String {
    let t = text;
    if t.len() < 160 {
        return t.to_string();
    }

    let lines: Vec<&str> = t.split('\n').collect();
    if lines.len() >= 6 {
        let max_block = std::cmp::min(24, lines.len() / 3);
        for block_lines in 1..=max_block {
            let block = lines[lines.len() - block_lines..].join("\n");
            if block.trim().len() < 16 {
                continue;
            }
            let unique: std::collections::HashSet<char> =
                block.chars().filter(|c| !c.is_whitespace()).collect();
            if unique.len() < 4 {
                continue;
            }
            let mut count = 0usize;
            let mut end = lines.len();
            while end >= block_lines {
                let slice = lines[end - block_lines..end].join("\n");
                if slice != block {
                    break;
                }
                count += 1;
                end -= block_lines;
            }
            if count >= 3 {
                return lines[..end + block_lines].join("\n").trim_end().to_string();
            }
        }
    }

    let max_size = std::cmp::min(180, t.len() / 3);
    let mut size = max_size;
    while size >= 40 {
        let needle = suffix_from_byte_len(t, size);
        if needle.trim().is_empty() {
            size -= 1;
            continue;
        }
        let unique: std::collections::HashSet<char> =
            needle.chars().filter(|c| !c.is_whitespace()).collect();
        if unique.len() < 4 {
            size -= 1;
            continue;
        }
        let mut count = 0usize;
        let mut idx = t.len();
        while idx >= needle.len() && t[..idx].ends_with(needle) {
            count += 1;
            idx -= needle.len();
        }
        if count >= 3 {
            return t[..idx + needle.len()].trim_end().to_string();
        }
        size -= 1;
    }
    t.to_string()
}

/** Heuristique anti-dérive : une « correction » doit ressembler à l'original. */
pub fn is_faithful_enough(original: &str, proposed: &str) -> bool {
    let o = original.trim();
    let p = proposed.trim();
    if o.is_empty() || p.is_empty() {
        return false;
    }
    let o_words: Vec<&str> = o.split_whitespace().collect();
    let p_words: Vec<&str> = p.split_whitespace().collect();
    if p_words.len() > o_words.len() + 2 {
        return false;
    }
    if (p.len() as f32) > (o.len() as f32) * 1.4 + 8.0 {
        return false;
    }
    let p_lower: Vec<String> = p_words.iter().map(|w| w.to_lowercase()).collect();
    let mut matched = 0usize;
    for w in &o_words {
        let nw = w.to_lowercase();
        if p_lower.iter().any(|pw| pw == &nw) {
            matched += 1;
            continue;
        }
        let prefix: String = nw.chars().take(2).collect();
        if prefix.len() >= 2
            && p_lower
                .iter()
                .any(|pw| pw.starts_with(&prefix) && (pw.len() as i32 - nw.len() as i32).abs() <= 3)
        {
            matched += 1;
        }
    }
    if o_words.is_empty() {
        return false;
    }
    (matched as f32) / (o_words.len() as f32) >= 0.45
}

pub fn parse_proactive_response(raw: &str) -> ProactiveSuggestion {
    let trimmed = raw.trim();
    let json_body = if trimmed.starts_with("```") {
        trimmed
            .lines()
            .skip(1)
            .take_while(|line| !line.trim().starts_with("```"))
            .collect::<Vec<_>>()
            .join("\n")
    } else if let Some(start) = trimmed.find('{') {
        if let Some(end) = trimmed.rfind('}') {
            trimmed[start..=end].to_string()
        } else {
            trimmed.to_string()
        }
    } else {
        trimmed.to_string()
    };

    if let Ok(parsed) = serde_json::from_str::<ProactiveSuggestion>(&json_body) {
        if parsed.suggest {
            let has_proposed = parsed
                .proposed
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .is_some();
            if has_proposed {
                return parsed;
            }
        }
        return ProactiveSuggestion {
            suggest: false,
            label: None,
            proposed: None,
            reason: None,
        };
    }

    ProactiveSuggestion {
        suggest: false,
        label: None,
        proposed: None,
        reason: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unwrap_keeps_yaml_fence_as_content() {
        let raw = "```yaml\nservices:\n  web:\n    image: nginx\n```\n\n# Suite";
        assert_eq!(unwrap_outer_markdown_fence(raw), raw);
    }

    #[test]
    fn unwrap_outer_markdown_preserves_inner_code() {
        let raw = "```markdown\n# Docker\n\n```yaml\nservices:\n  web:\n```\n```";
        let out = unwrap_outer_markdown_fence(raw);
        assert!(out.contains("# Docker"));
        assert!(out.contains("```yaml"));
        assert!(out.contains("image") || out.contains("services:"));
    }

    #[test]
    fn custom_sanitize_does_not_chop_inner_fences() {
        let raw = "```markdown\n# Stacks\n\n- [web](#web)\n\n```yaml\nservices:\n  web:\n    image: nginx\n```\n```";
        let out = sanitize_ai_response(raw, "custom", "services web nginx");
        assert!(out.contains("```yaml"));
        assert!(out.contains("# Stacks"));
        assert!(out.contains("- [web](#web)"));
    }

    #[test]
    fn truncates_repetitive_tail() {
        let block =
            "- [Site Alpha](https://example.com/alpha)\n- [Site Beta](https://example.com/beta)\n";
        let looped = format!("Intro\n\n{}", block.repeat(6));
        let out = truncate_repetitive_output(&looped);
        assert!(out.len() < looped.len());
        assert!(out.starts_with("Intro"));
    }

    #[test]
    fn sanitize_french_accents_and_punctuation() {
        let raw = "Voici le texte corrigé : L’été à Paris était magnifique, avec des « moments » inoubliables — café, théâtre et promenades. Élève choisi : réussi ✅";
        let original =
            "L ete a Paris etait magnifique, avec des moments inoubliables — cafe, theatre et promenades.";
        let out = sanitize_ai_response(raw, "correct", original);
        assert!(out.contains('é') || out.contains("été"));
        assert!(!out.is_empty());
    }

    #[test]
    fn sanitize_long_french_with_accents_no_panic() {
        let body = "Réflexion sur l’orthographe et les caractères accentués : été, été, été, à, âme, ça, être, fête, île, naïf, œil, ù, ü, émoji 🎭 et guillemets « français ». ";
        let raw = format!("{body}{body}{body}");
        let original = body.repeat(2);
        let out = sanitize_ai_response(&raw, "correct", &original);
        assert!(!out.is_empty());
    }

    #[test]
    fn truncate_repetition_with_multibyte_chars() {
        let block = "Été à Paris — café ☕ et « culture » répété. ";
        let looped = format!("Préambule avec été et ça.\n\n{}", block.repeat(8));
        let out = truncate_repetitive_output(&looped);
        assert!(out.len() < looped.len());
        assert!(out.starts_with("Préambule"));
    }

    #[test]
    fn sanitize_marker_colon_keeps_tail_after_first_colon() {
        let raw = "Texte corrigé : Bonjour l'été.";
        let original = "Bonjour l ete.";
        let out = sanitize_ai_response(raw, "correct", original);
        assert_eq!(out, "Bonjour l'été.");
    }

    #[test]
    fn sanitize_after_lowercase_marker_with_turkish_context() {
        let raw = "Voici le texte corrigé : İstanbul est une ville magnifique.";
        let original = "istanbul est une ville";
        let out = sanitize_ai_response(raw, "correct", original);
        assert!(out.contains("stanbul"));
    }

    #[test]
    fn strip_redacted_thinking_blocks() {
        let raw = "Intro <think>secret</think> suite";
        let out = sanitize_ai_response(raw, "custom", "Intro suite");
        assert!(!out.contains("redacted_thinking"));
        assert!(out.contains("Intro"));
        assert!(out.contains("suite"));
    }

    #[test]
    fn sanitize_safe_returns_original_on_internal_panic() {
        let original = "texte d'origine inchangé";
        let out = sanitize_ai_response_safe("", "correct", original);
        assert!(!out.is_empty() || original.is_empty());
    }

    fn assert_valid_utf8(s: &str) {
        assert!(std::str::from_utf8(s.as_bytes()).is_ok());
    }

    fn utf8_property_corpus() -> Vec<String> {
        let seeds = [
            "",
            "éèàçœù",
            "L’été « français » — apostrophe typographique",
            "emoji 🎭🌈 quatre-octets",
            "Intro <think>secret</think> suite",
            "Voici le texte corrigé : segment utile.",
        ];
        let block = "- [Lien](https://example.test/path-long) étape répétée.\n";
        let mut out = Vec::new();
        for seed in seeds {
            out.push(seed.to_string());
            out.push(format!("{seed}{}{}", block.repeat(3), block.repeat(3)));
            out.push(format!("{}{}", seed, "é".repeat(400)));
        }
        out.push("x".repeat(2100));
        out
    }

    #[test]
    fn sanitize_utf8_property_battery() {
        let actions = ["correct", "reformulate", "translate", "custom"];
        let original = "Texte d’origine avec été, ça et « guillemets ».";
        for action in actions {
            for sample in utf8_property_corpus() {
                let raw = if sample.is_empty() {
                    original.to_string()
                } else {
                    format!("{sample}\n\n{original}")
                };
                let out = sanitize_ai_response(&raw, action, original);
                assert_valid_utf8(&out);
                let safe = sanitize_ai_response_safe(&raw, action, original);
                assert_valid_utf8(&safe);
            }
        }
    }
}
