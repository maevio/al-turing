//! Finding things: full-text search, calendar, recently edited, backlinks and markers.

use crate::error::CoreError;
use crate::search::{self, SearchHit};
use crate::search_filter::SearchFilter;

use super::Workspace;

impl Workspace {
    /// Indexes everything pending right now (otherwise it happens about a second after changes).
    pub fn flush_search_index(&self) {
        self.indexer.flush();
    }

    /// Rebuilds the search index from the documents (DS-T10).
    pub fn rebuild_search_index(&self) {
        self.indexer.rebuild();
    }

    /// The date values of all collections between two moments (ms since 1970), for the calendar
    /// (M19-2, D-93).
    pub fn calendar_items(
        &self,
        from_ms: f64,
        to_ms: f64,
    ) -> Result<Vec<crate::calendar::CalendarItem>, CoreError> {
        // Which collections can be seen comes from the projected tree: bring it up to date first.
        self.indexer.flush();
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        crate::calendar::items(&reader, from_ms, to_ms)
    }

    /// The pages whose content changed last (M14-3); a second behind the typing (the indexer).
    pub fn recently_edited(
        &self,
        limit: usize,
    ) -> Result<Vec<crate::recent::RecentEdit>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        crate::recent::recently_edited(&reader, limit)
    }

    /// What links to a page, and where its title is named without a link (M14-1, NAV-16). Pending
    /// changes are indexed first, so a link set a moment ago is there.
    pub fn backlinks(&self, page_id: &str) -> Result<crate::backlinks::Backlinks, CoreError> {
        self.indexer.flush();
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        crate::backlinks::backlinks(&reader, page_id)
    }

    /// Paragraph markers and check list items on visible pages (M14-7, NAV-21). Pending changes are
    /// indexed first, so a marker set a moment ago is in the list.
    pub fn marker_places(&self, limit: usize) -> Result<crate::markers::MarkerOverview, CoreError> {
        self.marker_places_in(limit, &SearchFilter::default())
    }

    /// The marker places a search filter lets through (SR-07).
    pub fn marker_places_in(
        &self,
        limit: usize,
        filter: &SearchFilter,
    ) -> Result<crate::markers::MarkerOverview, CoreError> {
        self.indexer.flush();
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        crate::markers::marker_places(&reader, limit, filter)
    }

    /// Full-text search over the pages that are not in the trash (M4-2).
    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>, CoreError> {
        self.search_in(query, limit, &SearchFilter::default())
    }

    /// Full-text search, narrowed by a filter (SR-07).
    pub fn search_in(
        &self,
        query: &str,
        limit: usize,
        filter: &SearchFilter,
    ) -> Result<Vec<SearchHit>, CoreError> {
        let reader = self.reader.lock().map_err(|_| CoreError::WriterStopped)?;
        search::search(&reader, query, limit, filter)
    }

    /// Why the search index is behind, if it is.
    pub fn search_index_error(&self) -> Option<String> {
        self.indexer.last_error()
    }
}
