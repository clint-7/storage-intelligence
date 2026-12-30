// Minimal preprocessor for windres (.rc files): expands simple `#define NAME VALUE`
// object-like macros. Building with rustc: rustc tools/rc_preprocessor.rs -o <bin>/gcc.exe
// This exists only because the build machine has binutils' windres but no gcc.

use std::collections::HashMap;
use std::io::Write;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--version" || a == "-v") {
        println!("gcc (Storage Intelligence rc preprocessor shim) 1.0");
        return;
    }
    // Pick the input file: the last non-flag argument that exists.
    let input = args
        .iter()
        .rev()
        .find(|a| !a.starts_with('-') && std::path::Path::new(a).is_file())
        .cloned();
    let Some(input) = input else {
        eprintln!("rc preprocessor shim: no input file");
        std::process::exit(1);
    };
    let text = match std::fs::read_to_string(&input) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("rc preprocessor shim: cannot read {}: {}", input, e);
            std::process::exit(1);
        }
    };
    let mut macros: HashMap<String, String> = HashMap::new();
    let mut out = String::new();
    for line in text.lines() {
        let trimmed = line.trim_start();
        if let Some(rest) = trimmed.strip_prefix("#define") {
            let rest = rest.trim_start();
            let mut parts = rest.splitn(2, char::is_whitespace);
            if let Some(name) = parts.next() {
                if !name.contains('(') {
                    let value = parts.next().unwrap_or("").trim().to_string();
                    macros.insert(name.to_string(), value);
                }
            }
            continue;
        }
        if trimmed.starts_with('#') {
            // Drop other preprocessor directives (#include, #ifdef ...) except #pragma.
            if trimmed.starts_with("#pragma") {
                out.push_str(line);
                out.push('\n');
            }
            continue;
        }
        out.push_str(&expand(line, &macros));
        out.push('\n');
    }
    let _ = std::io::stdout().write_all(out.as_bytes());
}

fn expand(line: &str, macros: &HashMap<String, String>) -> String {
    let mut result = String::with_capacity(line.len());
    let mut token = String::new();
    let in_string = false;
    let mut chars = line.chars().peekable();
    let mut quoted = in_string;
    while let Some(c) = chars.next() {
        if c == '"' {
            quoted = !quoted;
            if !token.is_empty() {
                result.push_str(&substitute(&token, macros));
                token.clear();
            }
            result.push(c);
            continue;
        }
        if !quoted && (c.is_ascii_alphanumeric() || c == '_') {
            token.push(c);
        } else {
            if !token.is_empty() {
                result.push_str(&substitute(&token, macros));
                token.clear();
            }
            result.push(c);
        }
    }
    if !token.is_empty() {
        result.push_str(&substitute(&token, macros));
    }
    result
}

fn substitute(token: &str, macros: &HashMap<String, String>) -> String {
    // Do not replace numbers or hex literals as identifiers, only known macro names.
    if token.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
        return token.to_string();
    }
    match macros.get(token) {
        Some(v) => v.clone(),
        None => token.to_string(),
    }
}
