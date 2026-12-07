//! What kind of place a folder is (SET-01, D-20): a sync service can copy or replace an open
//! database while it is written, a network or removable drive can vanish. Such places get a
//! warning. Recognised by the path alone, the same way on every system the app runs on.

use std::path::Path;

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum LocationKind {
    /// A folder on the computer's own disk.
    Local,
    /// Kept in step by a file sync service.
    CloudSync { service: String },
    /// A shared folder on another computer.
    Network,
    /// An external disk or a mounted volume (on macOS this may also be a network share).
    Removable,
}

impl LocationKind {
    /// Whether the live database should not be kept here (a warning is shown).
    pub fn is_risky(&self) -> bool {
        !matches!(self, LocationKind::Local)
    }
}

/// Folder names of sync services, wherever they appear in a path.
const SYNC_FOLDERS: &[(&str, &str)] = &[
    ("dropbox", "Dropbox"),
    ("google drive", "Google Drive"),
    ("icloud drive", "iCloud Drive"),
    ("iclouddrive", "iCloud Drive"),
    ("nextcloud", "Nextcloud"),
    ("owncloud", "ownCloud"),
    ("pcloud drive", "pCloud"),
    ("seafile", "Seafile"),
    ("box", "Box"),
    ("mega", "MEGA"),
    ("megasync", "MEGA"),
];

/// Classifies `path`; `home` is the user's home folder if known.
pub fn classify(path: &Path, home: Option<&Path>) -> LocationKind {
    let text = path.to_string_lossy().replace('\\', "/");
    let lower = text.to_lowercase();
    let parts: Vec<&str> = lower.split('/').filter(|part| !part.is_empty()).collect();

    // Windows shares (\\server\share) and Linux desktop network mounts.
    if text.starts_with("//") || lower.contains("/gvfs/") || lower.starts_with("/net/") {
        return LocationKind::Network;
    }
    // macOS: iCloud Drive and the providers of the system's file provider folder.
    if lower.contains("/library/mobile documents/") || lower.ends_with("/library/mobile documents")
    {
        return cloud("iCloud Drive");
    }
    if let Some(at) = parts
        .windows(2)
        .position(|pair| pair == ["library", "cloudstorage"])
        && let Some(provider) = parts.get(at + 2)
    {
        let name = provider.split('-').next().unwrap_or(provider);
        return cloud(match name {
            "googledrive" => "Google Drive",
            "onedrive" => "OneDrive",
            "dropbox" => "Dropbox",
            "box" => "Box",
            _ => "Cloud",
        });
    }
    if parts.iter().any(|part| part.starts_with("onedrive")) {
        return cloud("OneDrive");
    }
    // Sync services keep their folder directly in the home folder (~/Dropbox, ~/Nextcloud, …);
    // a folder with such a name deeper down is just a name.
    if let Some(home) = home {
        let home = home.to_string_lossy().replace('\\', "/").to_lowercase();
        let home_parts = home.split('/').filter(|part| !part.is_empty()).count();
        let below_home = lower.starts_with(home.trim_end_matches('/'));
        if below_home
            && let Some(first) = parts.get(home_parts)
            && let Some((_, service)) = SYNC_FOLDERS.iter().find(|(folder, _)| folder == first)
        {
            return cloud(service);
        }
    }
    if lower.starts_with("/volumes/")
        || lower.starts_with("/media/")
        || lower.starts_with("/mnt/")
        || lower.starts_with("/run/media/")
    {
        return LocationKind::Removable;
    }
    LocationKind::Local
}

fn cloud(service: &str) -> LocationKind {
    LocationKind::CloudSync {
        service: service.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    fn kind(path: &str, home: &str) -> LocationKind {
        classify(&PathBuf::from(path), Some(&PathBuf::from(home)))
    }

    const MAC: &str = "/Users/ada";

    #[test]
    fn local_folders_are_fine() {
        assert_eq!(
            kind("/Users/ada/Documents/Notizen", MAC),
            LocationKind::Local
        );
        assert_eq!(
            kind(
                "/Users/ada/Library/Application Support/de.alturing.desktop",
                MAC
            ),
            LocationKind::Local
        );
        assert_eq!(
            kind("C:\\Users\\Ada\\Documents", "C:\\Users\\Ada"),
            LocationKind::Local
        );
        assert_eq!(kind("/home/ada/notizen", "/home/ada"), LocationKind::Local);
        assert!(!LocationKind::Local.is_risky());
    }

    #[test]
    fn sync_services_are_recognised() {
        assert_eq!(
            kind(
                "/Users/ada/Library/Mobile Documents/com~apple~CloudDocs/Notizen",
                MAC
            ),
            cloud("iCloud Drive")
        );
        assert_eq!(
            kind(
                "/Users/ada/Library/CloudStorage/OneDrive-Persönlich/Notizen",
                MAC
            ),
            cloud("OneDrive")
        );
        assert_eq!(
            kind(
                "/Users/ada/Library/CloudStorage/GoogleDrive-ada@example.org/Meine Ablage",
                MAC
            ),
            cloud("Google Drive")
        );
        assert_eq!(kind("/Users/ada/Dropbox/Notizen", MAC), cloud("Dropbox"));
        assert_eq!(
            kind(
                "C:\\Users\\Ada\\OneDrive - Firma\\Notizen",
                "C:\\Users\\Ada"
            ),
            cloud("OneDrive")
        );
        assert_eq!(
            kind("/home/ada/Nextcloud/notizen", "/home/ada"),
            cloud("Nextcloud")
        );
        // A folder that only happens to be called like a service, outside the home folder.
        assert_eq!(kind("/srv/box/notizen", "/home/ada"), LocationKind::Local);
        assert!(cloud("Dropbox").is_risky());
    }

    #[test]
    fn network_and_removable_drives_are_recognised() {
        assert_eq!(
            kind("\\\\nas\\daten\\Notizen", "C:\\Users\\Ada"),
            LocationKind::Network
        );
        assert_eq!(
            kind(
                "/run/user/1000/gvfs/smb-share:server=nas,share=daten",
                "/home/ada"
            ),
            LocationKind::Network
        );
        assert_eq!(
            kind("/Volumes/Backup/Notizen", MAC),
            LocationKind::Removable
        );
        assert_eq!(
            kind("/media/ada/USB/notizen", "/home/ada"),
            LocationKind::Removable
        );
    }
}
