import { api } from '../api/client';

const API_BASE = '/timetable';

export const timetableService = {
  // Structures
  async getStructures(branch_id, academic_year_id) {
    const params = new URLSearchParams();
    if (branch_id) params.set('branch_id', branch_id);
    if (academic_year_id) params.set('academic_year_id', academic_year_id);
    return api.get(`${API_BASE}/structures?${params.toString()}`);
  },
  async createStructure(payload) {
    return api.post(`${API_BASE}/structures`, payload);
  },
  async deleteStructure(id) {
    return api.delete(`${API_BASE}/structures/${id}`);
  },

  // Class Mapping
  async saveClassMappings(payload) {
    return api.post(`${API_BASE}/mappings`, payload);
  },
  async unassignClass(payload) {
    return api.post(`${API_BASE}/mappings/unassign`, payload);
  },

  // Class Subject Mappings (Teacher & Weekly Periods)
  async getClassSubjectMappings({ branch_id, academic_year_id, class_id, section_id }) {
    const params = new URLSearchParams({
      ...(branch_id ? { branch_id } : {}),
      ...(academic_year_id ? { academic_year_id } : {}),
      class_id,
      section_id: section_id || 'all',
    });
    return api.get(`${API_BASE}/subject-mappings?${params.toString()}`);
  },
  async saveClassSubjectMappings(payload) {
    return api.post(`${API_BASE}/subject-mappings`, payload);
  },

  // Weekly Grid & Slots
  async getWeeklyTimetable({ branch_id, academic_year_id, class_id, section_id }) {
    const params = new URLSearchParams({
      ...(branch_id ? { branch_id } : {}),
      ...(academic_year_id ? { academic_year_id } : {}),
      class_id,
      section_id: section_id || 'all',
    });
    return api.get(`${API_BASE}/weekly?${params.toString()}`);
  },
  async saveSlot(payload) {
    return api.post(`${API_BASE}/slot`, payload);
  },
  async clearSlot(payload) {
    return api.post(`${API_BASE}/slot/clear`, payload);
  },
};
