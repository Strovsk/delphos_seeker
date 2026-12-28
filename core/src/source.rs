use std::fs;
use std::path::Path;

use serde::Serialize;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeRange {
    pub start_line: usize,
    pub start_column: usize,
    pub end_line: usize,
    pub end_column: usize,
}

impl CodeRange {
    pub fn overlaps(&self, other: &CodeRange) -> bool {
        (self.start_line, self.start_column) < (other.end_line, other.end_column)
            && (other.start_line, other.start_column) < (self.end_line, self.end_column)
    }
}

pub struct Source {
    pub text: String,
    line_starts: Vec<usize>,
    is_ascii: bool,
}

impl Source {
    pub fn new(text: String) -> Self {
        let line_starts = std::iter::once(0)
            .chain(
                text.bytes()
                    .enumerate()
                    .filter(|(_, byte)| *byte == b'\n')
                    .map(|(index, _)| index + 1),
            )
            .collect();
        let is_ascii = text.is_ascii();
        Self {
            text,
            line_starts,
            is_ascii,
        }
    }

    pub fn range(&self, start: usize, end: usize) -> CodeRange {
        let (start_line, start_column) = self.position(start);
        let (end_line, end_column) = self.position(end);
        CodeRange {
            start_line,
            start_column,
            end_line,
            end_column,
        }
    }

    fn position(&self, offset: usize) -> (usize, usize) {
        let line = self.line_starts.partition_point(|start| *start <= offset) - 1;
        let start = self.line_starts[line];
        let column = if self.is_ascii {
            offset - start
        } else {
            self.text[start..offset].encode_utf16().count()
        };
        (line, column)
    }
}

pub fn read_text(file: &Path) -> Option<String> {
    let bytes = fs::read(file).ok()?;
    Some(String::from_utf8(bytes).unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned()))
}
