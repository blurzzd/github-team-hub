use crate::error::{AppError, AppResult};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand::RngCore;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;

/// PKCE S256 pair generated locally in Rust for secure desktop OAuth.
#[derive(Debug, Clone, Serialize)]
pub struct PkcePair {
    pub code_verifier: String,
    pub code_challenge: String,
    pub code_challenge_method: String,
}

/// Callback payload extracted from the localhost loopback redirect.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct OAuthCallbackResult {
    pub code: String,
    pub state: String,
}

/// Generates a RFC 7636 compliant PKCE S256 verifier and challenge.
pub fn generate_pkce_pair() -> PkcePair {
    let mut verifier_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut verifier_bytes);
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);

    let mut hasher = Sha256::new();
    hasher.update(code_verifier.as_bytes());
    let digest = hasher.finalize();
    let code_challenge = URL_SAFE_NO_PAD.encode(digest);

    PkcePair {
        code_verifier,
        code_challenge,
        code_challenge_method: "S256".to_string(),
    }
}

/// Parses `code` and `state` from an HTTP GET request line received by the loopback listener.
pub fn parse_oauth_callback_request(http_request: &str) -> AppResult<OAuthCallbackResult> {
    let request_line = http_request
        .lines()
        .next()
        .ok_or_else(|| AppError::OAuth("Empty HTTP callback request".to_string()))?;

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts
        .next()
        .ok_or_else(|| AppError::OAuth("Missing request path in callback".to_string()))?;

    if method != "GET" {
        return Err(AppError::OAuth(format!(
            "Unsupported callback HTTP method: {method}"
        )));
    }

    let parsed = Url::parse(&format!("http://127.0.0.1{path}"))
        .map_err(|e| AppError::OAuth(format!("Invalid callback URL: {e}")))?;

    let mut code = None;
    let mut state = None;
    let mut error_param = None;

    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => error_param = Some(v.into_owned()),
            _ => {}
        }
    }

    if let Some(err) = error_param {
        return Err(AppError::OAuth(format!("GitHub OAuth declined or failed: {err}")));
    }

    match (code, state) {
        (Some(c), Some(s)) if !c.is_empty() && !s.is_empty() => {
            Ok(OAuthCallbackResult { code: c, state: s })
        }
        _ => Err(AppError::OAuth(
            "Callback missing required code or state query parameters".to_string(),
        )),
    }
}

/// Binds an ephemeral localhost loopback port (`127.0.0.1:0`) for desktop OAuth redirects.
pub async fn bind_loopback_listener() -> AppResult<(TcpListener, String)> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/oauth/callback");
    Ok((listener, redirect_uri))
}

/// Waits for a single OAuth callback request on the loopback listener with a timeout.
pub async fn wait_for_loopback_callback(
    listener: TcpListener,
    timeout_secs: u64,
) -> AppResult<OAuthCallbackResult> {
    let accept_result = tokio::time::timeout(Duration::from_secs(timeout_secs), listener.accept())
        .await
        .map_err(|_| AppError::OAuth("Timed out waiting for GitHub sign-in".to_string()))?;

    let (mut stream, _) = accept_result?;
    let mut buf = [0u8; 4096];
    let bytes_read = stream.read(&mut buf).await?;
    let request_str = String::from_utf8_lossy(&buf[..bytes_read]);

    let result = parse_oauth_callback_request(&request_str);

    let html_body = match &result {
        Ok(_) => "<!doctype html><html><body style='font-family:system-ui;background:#09090b;color:#fafafa;display:flex;align-items:center;justify-content:center;height:100vh;margin:0'><div style='text-align:center'><h2>Signed in to GitHub Team Hub</h2><p style='color:#a1a1aa'>You can close this browser tab and return to the desktop app.</p></div></body></html>",
        Err(_) => "<!doctype html><html><body style='font-family:system-ui;background:#09090b;color:#fafafa;display:flex;align-items:center;justify-content:center;height:100vh;margin:0'><div style='text-align:center'><h2>Authentication Failed</h2><p style='color:#f87171'>Please return to GitHub Team Hub and try again.</p></div></body></html>",
    };

    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html_body.len(),
        html_body
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.flush().await;

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_generates_valid_s256_challenge() {
        let pair = generate_pkce_pair();
        assert_eq!(pair.code_challenge_method, "S256");
        assert!(pair.code_verifier.len() >= 43);

        let mut hasher = Sha256::new();
        hasher.update(pair.code_verifier.as_bytes());
        let expected = URL_SAFE_NO_PAD.encode(hasher.finalize());
        assert_eq!(pair.code_challenge, expected);
    }

    #[test]
    fn parses_valid_oauth_callback() {
        let req = "GET /oauth/callback?code=gho_test123&state=state_xyz789 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        let parsed = parse_oauth_callback_request(req).expect("should parse");
        assert_eq!(
            parsed,
            OAuthCallbackResult {
                code: "gho_test123".to_string(),
                state: "state_xyz789".to_string(),
            }
        );
    }

    #[test]
    fn rejects_oauth_callback_with_error() {
        let req = "GET /oauth/callback?error=access_denied HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        let err = parse_oauth_callback_request(req).expect_err("should fail");
        assert!(err.to_string().contains("access_denied"));
    }
}
