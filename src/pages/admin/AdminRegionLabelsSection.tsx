import { Navigate } from "react-router-dom";

/**
 * Standalone region-labels route folded into Regions (`?tab=labels`).
 * Kept so old lazy imports / bookmarks can redirect cleanly.
 */
export function AdminRegionLabelsSection() {
  return <Navigate to="/admin/compute/regions?tab=labels" replace />;
}

export default AdminRegionLabelsSection;
