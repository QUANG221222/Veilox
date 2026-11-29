pub(super) fn preserved(draft: &str, rewrite: &str) -> bool {
    let draft = draft.to_lowercase();
    let rewrite = rewrite.to_lowercase();
    let required = conditions(&draft);
    let supplied = conditions(&rewrite);
    required
        .iter()
        .all(|condition| supplied.contains(condition))
}

fn conditions(text: &str) -> Vec<Vec<&str>> {
    let bytes = text.as_bytes();
    let mut start = 0;
    let mut conditions = Vec::new();
    for (end, separator) in text
        .char_indices()
        .chain(std::iter::once((text.len(), '\n')))
    {
        if !matches!(separator, '.' | ',' | ';' | ':' | '!' | '?' | '\n' | '\r') {
            continue;
        }
        if matches!(separator, '.' | ':' | '!' | '?')
            && text[end + 1..]
                .chars()
                .next()
                .is_some_and(|next| !next.is_whitespace())
        {
            continue;
        }
        if separator == ','
            && end > 0
            && bytes[end - 1].is_ascii_digit()
            && bytes.get(end + 1).is_some_and(u8::is_ascii_digit)
        {
            continue;
        }
        let words: Vec<_> = text[start..end]
            .split_whitespace()
            .map(|word| word.trim_matches(['"', '“', '”', '`', '(', ')']))
            .filter(|word| !word.is_empty())
            .collect();
        if let Some(index) = (0..words.len()).find(|index| starts_condition(&words, *index)) {
            conditions.push(words[index..].to_vec());
        }
        start = end + separator.len_utf8();
    }
    conditions
}

fn starts_condition(words: &[&str], index: usize) -> bool {
    let preceding = &words[..index];
    match &words[index..] {
        ["chỉ", next, ..] => {
            !matches!(preceding.last(), Some(&("địa" | "thậm" | "không")))
                && !preceding.ends_with(&["không", "phải"])
                && !matches!(
                    *next,
                    "ra" | "dẫn" | "số" | "mục" | "thị" | "định" | "tiêu" | "tay" | "trỏ"
                )
        }
        ["only", _, ..] => preceding.last() != Some(&"not"),
        ["giữ", "nguyên", _, ..] => {
            !preceding.ends_with(&["không", "cần"]) && !preceding.ends_with(&["không", "phải"])
        }
        ["không", next, _, ..] => matches!(
            *next,
            "được"
                | "đổi"
                | "thay"
                | "sửa"
                | "xóa"
                | "xoá"
                | "gọi"
                | "chạy"
                | "dùng"
                | "ghi"
                | "bật"
                | "tắt"
                | "gửi"
                | "đọc"
                | "vượt"
                | "restart"
                | "purge"
        ),
        ["đừng" | "never" | "don't" | "don’t", _, ..] | ["do" | "must", "not", _, ..] => true,
        ["keep" | "leave", _, .., "unchanged"] => true,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::preserved;

    #[test]
    fn requires_both_restriction_and_prohibition() {
        let draft = "API checkout chỉ lỗi lúc tải cao. Không đổi cấu hình production.";
        assert!(preserved(
            draft,
            "KHÔNG ĐỔI cấu hình production; API checkout chỉ lỗi lúc  tải cao!"
        ));
        assert!(!preserved(
            draft,
            "API checkout lỗi lúc tải cao. Không đổi cấu hình production."
        ));
        assert!(!preserved(
            draft,
            "API checkout chỉ lỗi lúc tải cao. Đổi cấu hình production."
        ));
    }

    #[test]
    fn preserves_decimals_and_rejects_negated_exclusivity() {
        assert!(!preserved(
            "Run only at rate 0.10.",
            "Run only at rate 0.20."
        ));
        assert!(!preserved(
            "Không đổi config.prod.toml.",
            "Không đổi config.dev.toml."
        ));
        assert!(!preserved(
            "Do not call https://test.example.",
            "Do not call https://other.example."
        ));
        assert!(!preserved(
            "Leave production settings unchanged.",
            "Update production settings."
        ));
        assert!(!preserved(
            "Chỉ lỗi lúc tải cao.",
            "Không chỉ lỗi lúc tải cao."
        ));
        assert!(!preserved(
            "Only read logs. Do not restart.",
            "Not only read logs. Do not restart."
        ));
        assert!(preserved(
            "Only read logs. Do not restart.",
            "Do not restart; only read logs."
        ));
    }

    #[test]
    fn ordinary_words_and_questions_are_not_restrictions() {
        assert!(preserved(
            "Chỉ ra chỉ số lỗi tại địa chỉ này. Làm được không?",
            "Tìm số liệu lỗi."
        ));
        assert!(preserved("", ""));
    }
}
