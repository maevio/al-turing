//! People who use the app on this device (D-136): each profile has a name, a picture and its own
//! workspaces. The active profile's workspaces are the settings' own fields (`workspace_dir`,
//! `workspaces`), so everything that reads them keeps working unchanged; the other profiles keep
//! theirs in their entry until they become active. Removing a profile removes only its entry: its
//! workspaces stay where they are.

use std::path::PathBuf;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::settings::{KnownWorkspace, Settings};

pub const MAX_PROFILE_NAME_CHARS: usize = 100;
/// A picture of 256 × 256 pixels held in the value takes well under this (picture.ts).
pub const MAX_PICTURE_CHARS: usize = 300_000;
/// Counted in UTF-16 units, as the interface counts them.
const MAX_EMOJI_UNITS: usize = 32;
const MAX_SYMBOL_CHARS: usize = 64;
const MAX_COLOR_CHARS: usize = 32;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    /// May be empty: the interface then shows a name of its own (the first profile starts so).
    pub name: String,
    #[serde(default)]
    pub picture: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    /// While another profile is active: its workspace folder (`None`: the app's default folder).
    #[serde(default)]
    pub workspace_dir: Option<PathBuf>,
    /// While another profile is active: the workspaces it opened, newest first.
    #[serde(default)]
    pub workspaces: Vec<KnownWorkspace>,
}

/// How a profile presents itself, as the user set it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileLook {
    pub name: String,
    #[serde(default)]
    pub picture: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
}

impl ProfileLook {
    /// The look with its name trimmed and shortened; a picture or color the interface could not
    /// show safely is refused rather than stored.
    pub fn checked(self) -> Result<Self, CoreError> {
        let name = self
            .name
            .trim()
            .chars()
            .take(MAX_PROFILE_NAME_CHARS)
            .collect();
        let picture = self.picture.filter(|picture| !picture.is_empty());
        if picture
            .as_deref()
            .is_some_and(|picture| !valid_picture(picture))
        {
            return Err(CoreError::Settings("unsupported profile picture".into()));
        }
        let color = self.color.filter(|color| !color.is_empty());
        if color.as_deref().is_some_and(|color| !valid_color(color)) {
            return Err(CoreError::Settings("unsupported profile color".into()));
        }
        Ok(Self {
            name,
            picture,
            color,
        })
    }
}

/// A symbol's id, `emoji:` with an emoji, or a small PNG, JPEG or WebP held as a data address.
/// Attachments are not allowed: they belong to a workspace, a profile to the device.
pub fn valid_picture(value: &str) -> bool {
    if value.len() > MAX_PICTURE_CHARS {
        return false;
    }
    if let Some(emoji) = value.strip_prefix("emoji:") {
        let units = emoji.encode_utf16().count();
        return units > 0 && units <= MAX_EMOJI_UNITS;
    }
    if let Some(image) = value.strip_prefix("data:image/") {
        let Some((kind, data)) = image.split_once(";base64,") else {
            return false;
        };
        let Ok(bytes) = STANDARD.decode(data) else {
            return false;
        };
        return match kind {
            "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
            "jpeg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
            "webp" => bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
            _ => false,
        };
    }
    is_id(value, MAX_SYMBOL_CHARS)
}

/// A preset's id or a color as `#rrggbb` (src/ui/accentColors.ts).
fn valid_color(value: &str) -> bool {
    match value.strip_prefix('#') {
        Some(hex) => hex.len() == 6 && hex.bytes().all(|byte| byte.is_ascii_hexdigit()),
        None => is_id(value, MAX_COLOR_CHARS),
    }
}

fn is_id(value: &str, max: usize) -> bool {
    !value.is_empty()
        && value.len() <= max
        && value
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn unknown(id: &str) -> CoreError {
    CoreError::Settings(format!("unknown profile {id}"))
}

impl Settings {
    /// Gives a device without profiles its first one, holding the workspaces it had: nothing about
    /// the data changes. Also repairs an active id that names no profile. Returns whether anything
    /// changed.
    pub fn ensure_profile(&mut self, new_id: impl FnOnce() -> String) -> bool {
        if self.profiles.is_empty() {
            let id = new_id();
            self.profiles.push(Profile {
                id: id.clone(),
                name: String::new(),
                picture: None,
                color: None,
                workspace_dir: None,
                workspaces: Vec::new(),
            });
            self.profile = Some(id);
            return true;
        }
        let known = self
            .profile
            .as_deref()
            .is_some_and(|id| self.profiles.iter().any(|profile| profile.id == id));
        if known {
            return false;
        }
        self.profile = self.profiles.first().map(|profile| profile.id.clone());
        true
    }

    pub fn active_profile(&self) -> Option<&Profile> {
        let id = self.profile.as_deref()?;
        self.profiles.iter().find(|profile| profile.id == id)
    }

    /// Adds a profile that starts with its own, new workspace in `workspace_dir`; it is not active
    /// yet. Returns its id.
    pub fn add_profile(&mut self, id: String, look: ProfileLook, workspace_dir: PathBuf) -> String {
        self.profiles.push(Profile {
            id: id.clone(),
            name: look.name,
            picture: look.picture,
            color: look.color,
            workspace_dir: Some(workspace_dir),
            workspaces: Vec::new(),
        });
        id
    }

    pub fn set_profile_look(&mut self, id: &str, look: ProfileLook) -> Result<(), CoreError> {
        let profile = self
            .profiles
            .iter_mut()
            .find(|profile| profile.id == id)
            .ok_or_else(|| unknown(id))?;
        profile.name = look.name;
        profile.picture = look.picture;
        profile.color = look.color;
        Ok(())
    }

    /// The folder `id` opens when it becomes active: its own, or the app's default (`None`).
    pub fn profile_workspace(&self, id: &str) -> Result<Option<PathBuf>, CoreError> {
        if self.profile.as_deref() == Some(id) {
            return Ok(self.workspace_dir.clone());
        }
        self.profiles
            .iter()
            .find(|profile| profile.id == id)
            .map(|profile| profile.workspace_dir.clone())
            .ok_or_else(|| unknown(id))
    }

    /// Makes `id` the active profile: the workspaces of the one active so far go into its entry,
    /// those of `id` become the settings' own. Called after its workspace was opened.
    pub fn activate_profile(&mut self, id: &str) -> Result<(), CoreError> {
        if self.profile.as_deref() == Some(id) {
            return Ok(());
        }
        let target = self
            .profiles
            .iter()
            .position(|profile| profile.id == id)
            .ok_or_else(|| unknown(id))?;
        let current = self.profile.clone();
        if let Some(active) = current.and_then(|current| {
            self.profiles
                .iter_mut()
                .find(|profile| profile.id == current)
        }) {
            active.workspace_dir = self.workspace_dir.take();
            active.workspaces = std::mem::take(&mut self.workspaces);
        }
        let profile = &mut self.profiles[target];
        self.workspace_dir = profile.workspace_dir.take();
        self.workspaces = std::mem::take(&mut profile.workspaces);
        self.profile = Some(id.to_owned());
        Ok(())
    }

    /// Takes a profile off this device's list; never the active one. Its workspaces stay on disk
    /// and join the list of the active profile, after its own, so none becomes hard to reach.
    pub fn remove_profile(&mut self, id: &str) -> Result<Profile, CoreError> {
        if self.profile.as_deref() == Some(id) {
            return Err(CoreError::Settings(
                "the active profile cannot be removed".into(),
            ));
        }
        let at = self
            .profiles
            .iter()
            .position(|profile| profile.id == id)
            .ok_or_else(|| unknown(id))?;
        let removed = self.profiles.remove(at);
        // Its last workspace is in its list once it was put away; only a profile that never got
        // that far lacks it, so its folder joins under the profile's name.
        let own_folder = removed.workspace_dir.as_ref().map(|dir| KnownWorkspace {
            path: dir.clone(),
            name: removed.name.clone(),
        });
        for mut known in removed.workspaces.iter().cloned().chain(own_folder) {
            if self.workspaces.iter().any(|own| own.path == known.path) {
                continue;
            }
            // Every profile starts with a workspace of the same name: whose it was tells them
            // apart in the list until it is opened and shows its own name again.
            if !removed.name.is_empty() && self.workspaces.iter().any(|own| own.name == known.name)
            {
                known.name = format!("{} ({})", known.name, removed.name);
            }
            self.workspaces.push(known);
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::path::Path;

    use super::*;

    fn look(name: &str) -> ProfileLook {
        ProfileLook {
            name: name.into(),
            picture: None,
            color: None,
        }
    }

    fn data_url(kind: &str, bytes: &[u8]) -> String {
        format!("data:image/{kind};base64,{}", STANDARD.encode(bytes))
    }

    #[test]
    fn a_device_without_profiles_gets_one_with_its_workspaces() {
        let mut settings = Settings::default();
        settings.remember_workspace(Path::new("/a"), "Privat");
        assert!(settings.ensure_profile(|| "p1".into()));
        assert_eq!(settings.profile.as_deref(), Some("p1"));
        assert_eq!(settings.profiles.len(), 1);
        // The workspaces stay the settings' own while the profile is active.
        assert_eq!(settings.workspaces.len(), 1);
        assert!(!settings.ensure_profile(|| unreachable!()));

        settings.profile = Some("gone".into());
        assert!(settings.ensure_profile(|| unreachable!()));
        assert_eq!(settings.profile.as_deref(), Some("p1"));
    }

    #[test]
    fn switching_profiles_swaps_their_workspaces_and_back() {
        let mut settings = Settings::default();
        settings.remember_workspace(Path::new("/privat"), "Privat");
        settings.workspace_dir = Some("/privat".into());
        settings.ensure_profile(|| "p1".into());
        settings.add_profile("p2".into(), look("Beruf"), "/data/workspaces/p2".into());
        assert_eq!(
            settings.profile_workspace("p2").unwrap(),
            Some(PathBuf::from("/data/workspaces/p2"))
        );

        settings.activate_profile("p2").unwrap();
        assert_eq!(settings.profile.as_deref(), Some("p2"));
        assert_eq!(settings.workspace_dir, Some("/data/workspaces/p2".into()));
        assert!(settings.workspaces.is_empty());
        let first = &settings.profiles[0];
        assert_eq!(first.workspace_dir, Some("/privat".into()));
        assert_eq!(first.workspaces[0].name, "Privat");

        settings.remember_workspace(Path::new("/data/workspaces/p2"), "Beruf");
        settings.activate_profile("p1").unwrap();
        assert_eq!(settings.workspace_dir, Some("/privat".into()));
        assert_eq!(settings.workspaces[0].name, "Privat");
        assert_eq!(settings.profiles[1].workspaces[0].name, "Beruf");
        assert!(settings.profiles[0].workspaces.is_empty());
        // An unknown profile changes nothing.
        let before = settings.clone();
        assert!(settings.activate_profile("nobody").is_err());
        assert!(settings.set_profile_look("nobody", look("X")).is_err());
        assert!(settings.profile_workspace("nobody").is_err());
        assert_eq!(settings, before);
    }

    #[test]
    fn a_profile_is_removed_from_the_list_only_when_not_active() {
        let mut settings = Settings::default();
        settings.ensure_profile(|| "p1".into());
        settings.remember_workspace(Path::new("/w/p1"), "Privat");
        settings.add_profile("p2".into(), look("Gast"), "/w/p2".into());
        settings.profiles[1].workspaces = vec![
            KnownWorkspace {
                path: "/w/p2".into(),
                name: "Privat".into(),
            },
            KnownWorkspace {
                path: "/w/p1".into(),
                name: "Privat".into(),
            },
        ];
        assert!(settings.remove_profile("p1").is_err());
        let removed = settings.remove_profile("p2").unwrap();
        assert_eq!(removed.workspace_dir, Some("/w/p2".into()));
        assert!(settings.remove_profile("p2").is_err());
        assert_eq!(settings.profiles.len(), 1);
        // Its workspaces stay reachable from the active profile, each once.
        let names: Vec<&str> = settings
            .workspaces
            .iter()
            .map(|known| known.name.as_str())
            .collect();
        assert_eq!(names, vec!["Privat", "Privat (Gast)"]);

        // A profile that was never active brings its folder under its own name.
        settings.add_profile("p3".into(), look("Neu"), "/w/p3".into());
        settings.remove_profile("p3").unwrap();
        assert_eq!(settings.workspaces[2].path, PathBuf::from("/w/p3"));
        assert_eq!(settings.workspaces[2].name, "Neu");
    }

    #[test]
    fn the_workspaces_of_inactive_profiles_follow_a_new_app_folder() {
        let mut settings = Settings::default();
        settings.ensure_profile(|| "p1".into());
        settings.add_profile("p2".into(), look("Beruf"), "/old/workspaces/p2".into());
        settings.profiles[1].workspaces.push(KnownWorkspace {
            path: "/old/workspaces/p2".into(),
            name: "Beruf".into(),
        });
        assert!(settings.rebase(Path::new("/old"), Path::new("/new")));
        let moved = &settings.profiles[1];
        assert_eq!(moved.workspace_dir, Some("/new/workspaces/p2".into()));
        assert_eq!(
            moved.workspaces[0].path,
            PathBuf::from("/new/workspaces/p2")
        );
        assert!(!settings.rebase(Path::new("/old"), Path::new("/new")));
    }

    #[test]
    fn settings_from_before_profiles_still_load_and_keep_them_afterwards() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            br#"{"workspaceDir": "/privat", "workspaces": [{"path": "/privat", "name": "Privat"}]}"#,
        )
        .unwrap();
        let mut settings = Settings::load(&path).unwrap();
        assert!(settings.profiles.is_empty());
        settings.ensure_profile(|| "p1".into());
        settings.save(&path).unwrap();
        let again = Settings::load(&path).unwrap();
        assert_eq!(again, settings);
        assert_eq!(again.active_profile().unwrap().id, "p1");
        assert_eq!(again.workspace_dir, Some("/privat".into()));
    }

    #[test]
    fn pictures_and_colors_are_checked_before_they_are_stored() {
        let png = data_url("png", b"\x89PNG\r\n\x1a\nrest");
        let jpeg = data_url("jpeg", &[0xff, 0xd8, 0xff, 0xe0, 1, 2]);
        let webp = data_url("webp", b"RIFF\x10\0\0\0WEBPVP8 ");
        for good in ["rocket", "emoji:🚀", "emoji:👨‍👩‍👧‍👦", &png, &jpeg, &webp]
        {
            assert!(valid_picture(good), "{good}");
        }
        let html = data_url("png", b"<script>alert(1)</script>");
        let svg = data_url("svg+xml", b"<svg/>");
        let long = format!("emoji:{}", "x".repeat(40));
        let huge = data_url("png", &vec![0x89; MAX_PICTURE_CHARS]);
        let attachment = format!("attachment:{}", "ab".repeat(32));
        for bad in [
            "",
            "Rocket",
            "emoji:",
            &long,
            &html,
            &svg,
            "data:image/png;base64,***",
            &huge,
            &attachment,
        ] {
            assert!(!valid_picture(bad), "{bad}");
        }

        let checked = ProfileLook {
            name: format!("  {}  ", "M".repeat(150)),
            picture: Some(String::new()),
            color: Some("#a1B2c3".into()),
        }
        .checked()
        .unwrap();
        assert_eq!(checked.name.chars().count(), MAX_PROFILE_NAME_CHARS);
        assert_eq!(checked.picture, None);
        let wrong_color = ProfileLook {
            color: Some("red; background: url(x)".into()),
            ..look("A")
        };
        assert!(wrong_color.checked().is_err());
        let wrong_picture = ProfileLook {
            picture: Some(html),
            ..look("A")
        };
        assert!(wrong_picture.checked().is_err());
    }
}
