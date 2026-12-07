import React, { useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Clock, Layers, Calendar, X } from 'lucide-react';
import { TimetableStructureView } from '../../components/timetable/TimetableStructureView';
import { TimetableClassMappingView } from '../../components/timetable/TimetableClassMappingView';
import { TimetableSlotAllocationView } from '../../components/timetable/TimetableSlotAllocationView';

export const TimetablePage = () => {
  const { subTab } = useParams();
  const navigate = useNavigate();
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  }, []);

  const activeTab = subTab || 'structures';

  const handleTabChange = (tabId) => {
    navigate(`/academics/timetable/${tabId}`);
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div
          className={`flex items-center justify-between px-4 py-2.5 rounded-xl text-xs font-bold border ${
            toast.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : toast.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-slate-50 text-slate-800 border-slate-200'
          }`}
        >
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="p-1 hover:opacity-70">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl p-1.5 border border-zinc-200/80 shadow-2xs flex items-center gap-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => handleTabChange('structures')}
          className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'structures' ? 'bg-zinc-900 text-white shadow-xs' : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>1. Timetable Structures</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('mappings')}
          className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'mappings' ? 'bg-zinc-900 text-white shadow-xs' : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>2. Class & Section Mapping</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('weekly-grid')}
          className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'weekly-grid' ? 'bg-zinc-900 text-white shadow-xs' : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>3. Subject & Teacher Weekly Grid</span>
        </button>
      </div>

      {activeTab === 'structures' && (
        <TimetableStructureView showToast={showToast} onStructureCreated={() => handleTabChange('mappings')} />
      )}

      {activeTab === 'mappings' && <TimetableClassMappingView showToast={showToast} />}

      {activeTab === 'weekly-grid' && <TimetableSlotAllocationView showToast={showToast} />}
    </div>
  );
};

export default TimetablePage;
