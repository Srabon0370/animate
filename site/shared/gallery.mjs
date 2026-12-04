// The /api/videos shape, shared by the hosted Worker and the local preview server so the two
// galleries cannot drift. Rows are plain metadata; the links are derived here only.
export const galleryList = (rows) => rows.map((v) => ({
  ...v,
  download: `/v/${encodeURIComponent(v.id)}`,
  poster: `/t/${encodeURIComponent(v.id)}.jpg`,
}));
