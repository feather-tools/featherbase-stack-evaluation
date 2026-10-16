//! Rights: per table, view / add records / edit records / change columns /
//! own; per module, create tables; and the app admin. Viewer, Editor, Owner
//! and Admin are presets of these (V1). Every entry point asks this module,
//! and DTOs carry its answers, so the SPA hides exactly what the server
//! refuses.

use std::collections::HashMap;

use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter};

use super::_entities::{module_rights, table_rights, tables, users};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Right {
    View,
    Add,
    Edit,
    ChangeColumns,
    Own,
}

#[derive(Clone, Copy, Default)]
struct TableRights {
    view: bool,
    add: bool,
    edit: bool,
    change_columns: bool,
    own: bool,
}

/// What one signed-in person may do.
#[derive(Clone, Debug)]
pub struct Access {
    pub user_id: i64,
    admin: bool,
    tables: HashMap<i64, TableRights>,
    modules: HashMap<i64, bool>,
}

impl std::fmt::Debug for TableRights {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "v{} a{} e{} c{} o{}",
            self.view, self.add, self.edit, self.change_columns, self.own
        )
    }
}

impl Access {
    /// Loads a person's rights.
    ///
    /// # Errors
    /// On a database error.
    pub async fn load<C: ConnectionTrait>(db: &C, user: &users::Model) -> ModelResult<Self> {
        let rows = table_rights::Entity::find()
            .filter(table_rights::Column::UserId.eq(user.id))
            .all(db)
            .await?;
        let tables = rows
            .into_iter()
            .map(|r| {
                let own = r.is_owner;
                (
                    r.table_id,
                    TableRights {
                        view: own || r.can_view || r.can_add || r.can_edit,
                        add: own || r.can_add,
                        edit: own || r.can_edit,
                        change_columns: own || r.can_change_columns,
                        own,
                    },
                )
            })
            .collect();
        let modules = module_rights::Entity::find()
            .filter(module_rights::Column::UserId.eq(user.id))
            .all(db)
            .await?
            .into_iter()
            .map(|r| (r.module_id, r.can_create_tables))
            .collect();
        Ok(Self {
            user_id: user.id,
            admin: user.is_admin,
            tables,
            modules,
        })
    }

    #[must_use]
    pub fn is_admin(&self) -> bool {
        self.admin
    }

    #[must_use]
    pub fn can(&self, table_id: i64, right: Right) -> bool {
        if self.admin {
            return true;
        }
        let r = self.tables.get(&table_id).copied().unwrap_or_default();
        match right {
            Right::View => r.view,
            Right::Add => r.add,
            Right::Edit => r.edit,
            Right::ChangeColumns => r.change_columns,
            Right::Own => r.own,
        }
    }

    #[must_use]
    pub fn can_create_tables(&self, module_id: i64) -> bool {
        self.admin || self.modules.get(&module_id).copied().unwrap_or(false)
    }

    /// Refuses unless I hold the right on the table; a table I can't even
    /// view is "not found", so its existence isn't leaked.
    ///
    /// # Errors
    /// `NotFound` or `Unauthorized`.
    pub fn require(&self, table: &tables::Model, right: Right) -> Result<()> {
        if table.deleted_at.is_some() && !self.admin {
            return Err(Error::NotFound);
        }
        if !self.can(table.id, Right::View) {
            return Err(Error::NotFound);
        }
        if !self.can(table.id, right) {
            return Err(Error::Unauthorized(
                "You don't have the right to do that.".into(),
            ));
        }
        Ok(())
    }
}
