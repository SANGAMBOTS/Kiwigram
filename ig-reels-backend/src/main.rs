use axum::{
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    routing::{get, post},
    Json, Router,
};
use reqwest::cookie::Jar;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, RwLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

const IG_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IG_APP_ID: &str = "936619743392459";

#[derive(Clone)]
struct IgSession {
    client: reqwest::Client,
    jar: Arc<Jar>,
    csrf_token: String,
    username: String,
}

#[derive(Clone, Default)]
struct AppState {
    sessions: Arc<RwLock<HashMap<String, IgSession>>>,
}

#[derive(Deserialize)]
struct LoginRequest {
    username: String,
    password: String,
    verification_code: Option<String>,
}

#[derive(Deserialize)]
struct SessionLoginRequest {
    session_id: String,
    csrf_token: Option<String>,
}

#[derive(Deserialize)]
struct LikeRequest {
    media_id: String,
    liked: Option<bool>,
}

#[derive(Serialize)]
struct ReelItem {
    id: String,
    code: String,
    url: String,
    video_url: String,
    thumb_url: String,
    caption: String,
    author_username: String,
    like_count: i64,
    liked: bool,
}

fn build_client(jar: Arc<Jar>) -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .cookie_provider(jar)
        .user_agent(IG_USER_AGENT)
        .build()
}

fn extract_csrf(jar: &Jar) -> String {
    if let Ok(url) = "https://www.instagram.com/".parse() {
        if let Some(cookie_hdr) = reqwest::cookie::CookieStore::cookies(jar, &url) {
            if let Ok(s) = cookie_hdr.to_str() {
                for part in s.split(';') {
                    let trimmed = part.trim();
                    if let Some(val) = trimmed.strip_prefix("csrftoken=") {
                        return val.to_string();
                    }
                }
            }
        }
    }
    String::new()
}

fn default_headers(csrf: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert("x-ig-app-id", HeaderValue::from_static(IG_APP_ID));
    headers.insert("x-requested-with", HeaderValue::from_static("XMLHttpRequest"));
    headers.insert("referer", HeaderValue::from_static("https://www.instagram.com/"));
    if let Ok(v) = HeaderValue::from_str(csrf) {
        headers.insert("x-csrftoken", v);
    }
    headers
}

fn bearer_token(headers: &HeaderMap) -> Option<String> {
    headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(|s| s.trim().to_string())
}

fn parse_media(media: &Value) -> Option<ReelItem> {
    let video_url = media
        .get("video_versions")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.get("url"))
        .and_then(|v| v.as_str())
        .or_else(|| media.get("video_url").and_then(|v| v.as_str()))?
        .to_string();

    let id = media
        .get("pk")
        .and_then(|v| v.as_str().map(str::to_string).or_else(|| v.as_i64().map(|n| n.to_string())))
        .or_else(|| media.get("id").and_then(|v| v.as_str()).map(str::to_string))
        .unwrap_or_default();

    let code = media
        .get("code")
        .and_then(|v| v.as_str())
        .or_else(|| media.get("shortcode").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();

    let thumb_url = media
        .get("image_versions2")
        .and_then(|v| v.get("candidates"))
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.get("url"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let caption = media
        .get("caption")
        .and_then(|v| v.get("text"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let author_username = media
        .get("user")
        .and_then(|u| u.get("username"))
        .and_then(|v| v.as_str())
        .unwrap_or("instagram")
        .to_string();

    let like_count = media.get("like_count").and_then(|v| v.as_i64()).unwrap_or(0);
    let liked = media.get("has_liked").and_then(|v| v.as_bool()).unwrap_or(false);

    Some(ReelItem {
        id,
        url: if code.is_empty() {
            String::new()
        } else {
            format!("https://www.instagram.com/reel/{}/", code)
        },
        code,
        video_url,
        thumb_url,
        caption,
        author_username,
        like_count,
        liked,
    })
}

async fn health() -> Json<Value> {
    Json(serde_json::json!({ "ok": true, "engine": "rust" }))
}

async fn ig_login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> (StatusCode, Json<Value>) {
    let jar = Arc::new(Jar::default());
    let client = match build_client(jar.clone()) {
        Ok(c) => c,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
            )
        }
    };

    // Bootstrap CSRF cookie from Instagram
    let _ = client.get("https://www.instagram.com/accounts/login/").send().await;
    let csrf = extract_csrf(&jar);
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let enc_password = format!("#PWD_INSTAGRAM_BROWSER:0:{}:{}", ts, req.password);

    let mut form = HashMap::new();
    form.insert("username", req.username.clone());
    form.insert("enc_password", enc_password);
    form.insert("queryParams", "{}".to_string());
    form.insert("optIntoOneTap", "false".to_string());
    if let Some(code) = &req.verification_code {
        form.insert("verificationCode", code.clone());
    }

    let resp = client
        .post("https://www.instagram.com/api/v1/web/accounts/login/ajax/")
        .headers(default_headers(&csrf))
        .form(&form)
        .send()
        .await;

    let json: Value = match resp {
        Ok(r) => r.json().await.unwrap_or_else(|_| serde_json::json!({})),
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
            )
        }
    };

    if json.get("two_factor_required").and_then(|v| v.as_bool()).unwrap_or(false) {
        return (
            StatusCode::OK,
            Json(serde_json::json!({ "ok": false, "needs_2fa": true, "error": "2FA code required" })),
        );
    }

    if !json.get("authenticated").and_then(|v| v.as_bool()).unwrap_or(false) {
        let msg = json
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("Instagram login failed. Check credentials or security challenge.");
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "ok": false, "error": msg, "raw": json })),
        );
    }

    let new_csrf = extract_csrf(&jar);
    let token = Uuid::new_v4().to_string();
    let session = IgSession {
        client,
        jar,
        csrf_token: if new_csrf.is_empty() { csrf } else { new_csrf },
        username: req.username.clone(),
    };
    state.sessions.write().unwrap().insert(token.clone(), session);

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "session_token": token,
            "username": req.username
        })),
    )
}

async fn ig_session_login(
    State(state): State<AppState>,
    Json(req): Json<SessionLoginRequest>,
) -> (StatusCode, Json<Value>) {
    let session_id = req.session_id.trim();
    if session_id.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "session_id is required" })),
        );
    }

    let jar = Arc::new(Jar::default());
    if let Ok(url) = "https://www.instagram.com/".parse() {
        jar.add_cookie_str(&format!("sessionid={}; Domain=.instagram.com; Path=/", session_id), &url);
        if let Some(csrf) = &req.csrf_token {
            if !csrf.trim().is_empty() {
                jar.add_cookie_str(&format!("csrftoken={}; Domain=.instagram.com; Path=/", csrf.trim()), &url);
            }
        }
    }

    let client = match build_client(jar.clone()) {
        Ok(c) => c,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
            )
        }
    };

    let _ = client.get("https://www.instagram.com/").send().await;
    let csrf = extract_csrf(&jar);

    let user_resp = client
        .get("https://www.instagram.com/api/v1/accounts/current_user/?edit=true")
        .headers(default_headers(&csrf))
        .send()
        .await;

    let username = match user_resp {
        Ok(r) if r.status().is_success() => {
            let json: Value = r.json().await.unwrap_or_else(|_| serde_json::json!({}));
            json.get("user")
                .and_then(|u| u.get("username"))
                .and_then(|v| v.as_str())
                .unwrap_or("instagram")
                .to_string()
        }
        Ok(r) => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({
                    "ok": false,
                    "error": format!("Invalid or expired Instagram sessionid (HTTP {})", r.status())
                })),
            )
        }
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
            )
        }
    };

    let token = Uuid::new_v4().to_string();
    let session = IgSession {
        client,
        jar,
        csrf_token: csrf,
        username: username.clone(),
    };
    state.sessions.write().unwrap().insert(token.clone(), session);

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "session_token": token,
            "username": username
        })),
    )
}

async fn ig_reels(State(state): State<AppState>, headers: HeaderMap) -> (StatusCode, Json<Value>) {
    let token = match bearer_token(&headers) {
        Some(t) => t,
        None => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Missing session token", "reels": [] })),
            )
        }
    };

    let session = match state.sessions.read().unwrap().get(&token).cloned() {
        Some(s) => s,
        None => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Session expired. Please login again.", "reels": [] })),
            )
        }
    };

    let mut form = HashMap::new();
    form.insert("page_size", "15");
    let resp = session
        .client
        .post("https://www.instagram.com/api/v1/clips/home/")
        .headers(default_headers(&session.csrf_token))
        .form(&form)
        .send()
        .await;

    let json: Value = match resp {
        Ok(r) => r.json().await.unwrap_or_else(|_| serde_json::json!({})),
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "ok": false, "error": e.to_string(), "reels": [] })),
            )
        }
    };

    let mut reels = Vec::new();
    if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
        for entry in items {
            let media = entry.get("media").unwrap_or(entry);
            if let Some(item) = parse_media(media) {
                reels.push(item);
            }
        }
    }

    (StatusCode::OK, Json(serde_json::json!({ "ok": true, "reels": reels })))
}

async fn ig_single_reel(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
) -> (StatusCode, Json<Value>) {
    let token = match bearer_token(&headers) {
        Some(t) => t,
        None => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Login required to load reel" })),
            )
        }
    };
    let session = match state.sessions.read().unwrap().get(&token).cloned() {
        Some(s) => s,
        None => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Session expired" })),
            )
        }
    };

    let url = format!("https://www.instagram.com/reel/{}/?__a=1&__d=dis", code);
    let resp = session
        .client
        .get(&url)
        .headers(default_headers(&session.csrf_token))
        .send()
        .await;

    let json: Value = match resp {
        Ok(r) => r.json().await.unwrap_or_else(|_| serde_json::json!({})),
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
            )
        }
    };

    if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
        if let Some(first) = items.first() {
            if let Some(item) = parse_media(first) {
                return (StatusCode::OK, Json(serde_json::json!({ "ok": true, "reel": item })));
            }
        }
    }

    (
        StatusCode::NOT_FOUND,
        Json(serde_json::json!({ "ok": false, "error": "Reel not found or inaccessible" })),
    )
}

async fn ig_like(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LikeRequest>,
) -> (StatusCode, Json<Value>) {
    let token = match bearer_token(&headers) {
        Some(t) => t,
        None => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Missing session token" })),
            )
        }
    };
    let session = match state.sessions.read().unwrap().get(&token).cloned() {
        Some(s) => s,
        None => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "ok": false, "error": "Session expired" })),
            )
        }
    };

    let liked = req.liked.unwrap_or(true);
    let action = if liked { "like" } else { "unlike" };
    let url = format!("https://www.instagram.com/api/v1/web/likes/{}/{}/", req.media_id, action);

    let res = session
        .client
        .post(&url)
        .headers(default_headers(&session.csrf_token))
        .send()
        .await;

    match res {
        Ok(r) if r.status().is_success() => {
            (StatusCode::OK, Json(serde_json::json!({ "ok": true, "liked": liked })))
        }
        Ok(r) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "ok": false, "error": format!("Instagram HTTP {}", r.status()) })),
        ),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "ok": false, "error": e.to_string() })),
        ),
    }
}

#[tokio::main]
async fn main() {
    let state = AppState::default();
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/health", get(health))
        .route("/api/ig/login", post(ig_login))
        .route("/api/ig/session", post(ig_session_login))
        .route("/api/ig/reels", get(ig_reels))
        .route("/api/ig/reel/:code", get(ig_single_reel))
        .route("/api/ig/like", post(ig_like))
        .layer(cors)
        .with_state(state);

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8000);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!("KiwiGram Rust IG Reels Backend listening on http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
