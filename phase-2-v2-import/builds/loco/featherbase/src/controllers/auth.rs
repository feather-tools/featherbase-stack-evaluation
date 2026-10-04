//! Sign-in (Loco auth, JWT). There is no public sign-up: people are seeded,
//! or added with `cargo loco task user_create` (V10).

use loco_rs::prelude::*;

use crate::{
    models::{_entities::users, users::LoginParams},
    views::auth::{CurrentResponse, LoginResponse},
};

#[debug_handler]
async fn login(State(ctx): State<AppContext>, Json(params): Json<LoginParams>) -> Result<Response> {
    let Ok(user) = users::Model::find_by_email(&ctx.db, &params.email).await else {
        return unauthorized("Invalid credentials!");
    };
    if !user.verify_password(&params.password) {
        return unauthorized("Invalid credentials!");
    }
    let jwt_secret = ctx.config.get_jwt_config()?;
    let token = user
        .generate_jwt(&jwt_secret.secret, jwt_secret.expiration)
        .or_else(|_| unauthorized("Invalid credentials!"))?;
    format::json(LoginResponse::new(&user, &token))
}

#[debug_handler]
async fn current(auth: auth::JWT, State(ctx): State<AppContext>) -> Result<Response> {
    let user = users::Model::find_by_pid(&ctx.db, &auth.claims.pid).await?;
    format::json(CurrentResponse::new(&user))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("/api/auth")
        .add("/login", post(login))
        .add("/current", get(current))
}
