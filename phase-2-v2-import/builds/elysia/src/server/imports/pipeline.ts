// The import pipeline, private to imports/: parse -> settle the columns -> check -> preview.
// prepare() is shared by plan() (the wizard) and the job, so the two can't disagree; the views are pure.
export { PlanRefused } from './choices'
export type { ResolvedColumn, PreparedColumn } from './columns'
export type { Mode, ModeView } from './mode'
export { prepare, ROW_LIMIT, type Prepared } from './prepare'
export { columnReviews, previewOf, type ColumnReview, type PreviewView } from './views'
