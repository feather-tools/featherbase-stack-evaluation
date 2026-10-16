//! My profile: time zone, date order and country (blank uses the browser's).

use loco_rs::prelude::*;
use sea_orm::ActiveValue::Set;

use crate::{
    dtos::tables::{MeView, ProfileUpdate},
    models::users,
};

fn view(u: &users::Model) -> MeView {
    MeView {
        id: u.id,
        name: u.name.clone(),
        email: u.email.clone(),
        is_admin: u.is_admin,
        time_zone: u.time_zone.clone(),
        date_order: u.date_order.clone(),
        country: u.country.clone(),
    }
}

#[debug_handler]
async fn show(
    auth: auth::JWTWithUser<users::Model>,
    State(_ctx): State<AppContext>,
) -> Result<Response> {
    format::json(view(&auth.user))
}

#[debug_handler]
async fn update(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Json(params): Json<ProfileUpdate>,
) -> Result<Response> {
    let blank = |s: Option<String>| s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    if let Some(z) = params.time_zone.as_deref().filter(|z| !z.is_empty()) {
        if z.parse::<chrono_tz::Tz>().is_err() {
            return bad_request("That isn't a time zone.");
        }
    }
    let mut active: users::ActiveModel = auth.user.into();
    active.time_zone = Set(blank(params.time_zone));
    active.date_order = Set(blank(params.date_order));
    active.country = Set(blank(params.country));
    let user = active.update(&ctx.db).await?;
    format::json(view(&user))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/me")
        .add("/", get(show))
        .add("/", put(update))
}
