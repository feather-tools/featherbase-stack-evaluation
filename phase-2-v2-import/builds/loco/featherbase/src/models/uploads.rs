pub use super::_entities::uploads::{ActiveModel, Entity, Model};
use std::{path::PathBuf, sync::Arc};

use bytes::Bytes;
use loco_rs::prelude::*;
use sea_orm::{entity::prelude::*, ActiveValue::Set};

pub type Uploads = Entity;

#[async_trait::async_trait]
impl ActiveModelBehavior for ActiveModel {
    async fn before_save<C>(self, _db: &C, insert: bool) -> std::result::Result<Self, DbErr>
    where
        C: ConnectionTrait,
    {
        if !insert && self.updated_at.is_unchanged() {
            let mut this = self;
            this.updated_at = sea_orm::ActiveValue::Set(chrono::Utc::now().into());
            Ok(this)
        } else {
            Ok(self)
        }
    }
}

impl Model {
    /// Stores an uploaded file (Loco storage) and records whose it is.
    ///
    /// # Errors
    /// On a storage or database error.
    pub async fn create(
        ctx: &AppContext,
        user_id: i64,
        file_name: &str,
        bytes: Bytes,
    ) -> Result<Self> {
        let pid = Uuid::new_v4();
        let key = format!("uploads/{pid}");
        ctx.storage.upload(&PathBuf::from(&key), &bytes).await?;
        let upload = ActiveModel {
            pid: Set(pid),
            user_id: Set(user_id),
            file_name: Set(file_name.to_string()),
            byte_size: Set(i64::try_from(bytes.len()).unwrap_or(i64::MAX)),
            storage_key: Set(key),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await?;
        Ok(upload)
    }

    /// My upload with this id; anyone else's is "not found".
    ///
    /// # Errors
    /// `NotFound` when it isn't mine or doesn't exist.
    pub async fn find_mine(db: &DatabaseConnection, pid: &str, user_id: i64) -> Result<Self> {
        let pid = Uuid::parse_str(pid).map_err(|_| Error::NotFound)?;
        Entity::find()
            .filter(super::_entities::uploads::Column::Pid.eq(pid))
            .filter(super::_entities::uploads::Column::UserId.eq(user_id))
            .one(db)
            .await?
            .ok_or(Error::NotFound)
    }

    /// The file's bytes.
    ///
    /// # Errors
    /// On a storage error.
    pub async fn bytes(&self, ctx: &AppContext) -> Result<Arc<Vec<u8>>> {
        let bytes: Vec<u8> = ctx
            .storage
            .download(&PathBuf::from(&self.storage_key))
            .await?;
        Ok(Arc::new(bytes))
    }
}
