import api from "../../../../services/api";

const BASE = "/api/auth/admins";
const data = (r) => r.data.data;

// Settings → Admins (server: admin-tools/admins.service.js). Every admin of the organisation has the
// same rights. Admins can be made from someone who already signs in here (a staff member, an
// educator, a supervisor — they keep their one login) or as a new login; taking admin rights away
// gives back what they were before.
export const adminsApi = {
  list: () => api.get(BASE).then(data),
  candidates: () => api.get(`${BASE}/candidates`).then(data),
  promote: (userId) => api.post(`${BASE}/promote`, { userId }).then(data),
  remove: (id) => api.delete(`${BASE}/${id}`).then(data),
  createAdmin: (body) => api.post(BASE, body).then(data),
  // See reassign-owner.service.js on the backend — moves a hub/curriculum/course/assessment to a
  // different admin, identified by email.
  reassignOwner: (body) => api.post("/api/admin-tools/reassign-owner", body).then(data),
};
