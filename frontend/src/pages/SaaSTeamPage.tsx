import { useState, useEffect, useMemo } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  CheckCircle2,
  XCircle,
  Key,
  Trash2,
  Edit3,
  RefreshCw,
  X,
  Save,
  Sparkles,
  Lock,
} from 'lucide-react';
import PageHeader from '@/components/common/PageHeader';
import ModernCheckbox from '@/components/common/ModernCheckbox';
import { useToastContext } from '@/contexts/ToastContext';
import api from '@/lib/api';

interface SaasPermissionItem {
  code: string;
  label: string;
  section: string;
  description: string;
}

interface SaasPreset {
  key: string;
  name: string;
  description: string;
  permissions: string[];
}

interface SaasMember {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  username: string;
  phone: string;
  role: string;
  isOwner: boolean;
  jobTitle: string;
  status: 'active' | 'inactive' | 'suspended';
  permissions: string[];
  lastLoginAt: string | null;
  createdAt: string | null;
}

export default function SaaSTeamPage() {
  const toast = useToastContext();
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<SaasMember[]>([]);
  const [catalog, setCatalog] = useState<SaasPermissionItem[]>([]);
  const [presets, setPresets] = useState<SaasPreset[]>([]);
  const [callerIsOwner, setCallerIsOwner] = useState(false);

  // Add/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<SaasMember | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    jobTitle: 'SaaS Operations Manager',
    status: 'active' as 'active' | 'inactive' | 'suspended',
    permissions: [] as string[],
  });

  // Reset Password Modal
  const [pwdTarget, setPwdTarget] = useState<SaasMember | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resettingPwd, setResettingPwd] = useState(false);

  const loadTeam = async () => {
    setLoading(true);
    try {
      const res = await api.get('/saas/team');
      const d = res.data?.data;
      if (d) {
        setMembers(Array.isArray(d.members) ? d.members : []);
        setCatalog(Array.isArray(d.permissionsCatalog) ? d.permissionsCatalog : []);
        setPresets(Array.isArray(d.presets) ? d.presets : []);
        setCallerIsOwner(Boolean(d.callerIsOwner));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Unable to load SaaS team members.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTeam();
  }, []);

  const groupedSections = useMemo(() => {
    const groups: Record<string, SaasPermissionItem[]> = {};
    for (const item of catalog) {
      if (!groups[item.section]) {
        groups[item.section] = [];
      }
      groups[item.section].push(item);
    }
    return Object.entries(groups);
  }, [catalog]);

  const openCreateModal = () => {
    const starter = presets.find((p) => p.key === 'all_in_one')?.permissions ?? [];
    setEditingMember(null);
    setForm({
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      password: '',
      jobTitle: 'All-in-One Operations Manager',
      status: 'active',
      permissions: [...starter],
    });
    setModalOpen(true);
  };

  const openEditModal = (m: SaasMember) => {
    setEditingMember(m);
    setForm({
      firstName: m.firstName,
      lastName: m.lastName,
      email: m.email,
      phone: m.phone || '',
      password: '',
      jobTitle: m.jobTitle || 'SaaS Staff',
      status: m.status,
      permissions: [...m.permissions],
    });
    setModalOpen(true);
  };

  const applyPreset = (preset: SaasPreset) => {
    setForm((prev) => ({
      ...prev,
      jobTitle: prev.jobTitle.trim() ? prev.jobTitle : preset.name,
      permissions: [...preset.permissions],
    }));
  };

  const togglePermission = (code: string) => {
    setForm((prev) => {
      const exists = prev.permissions.includes(code);
      return {
        ...prev,
        permissions: exists
          ? prev.permissions.filter((c) => c !== code)
          : [...prev.permissions, code],
      };
    });
  };

  const toggleSection = (items: SaasPermissionItem[]) => {
    const codes = items.map((i) => i.code);
    const allSelected = codes.every((c) => form.permissions.includes(c));
    setForm((prev) => ({
      ...prev,
      permissions: allSelected
        ? prev.permissions.filter((c) => !codes.includes(c))
        : Array.from(new Set([...prev.permissions, ...codes])),
    }));
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim() || !form.email.trim()) {
      toast.error('Name and email are required.');
      return;
    }
    if (!editingMember && form.password.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }

    setSaving(true);
    try {
      if (editingMember) {
        await api.put(`/saas/team/${editingMember.userId}`, {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          jobTitle: form.jobTitle.trim(),
          status: form.status,
          permissions: form.permissions,
        });
        toast.success('Team member and permissions updated!');
      } else {
        await api.post('/saas/team', {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password,
          jobTitle: form.jobTitle.trim(),
          permissions: form.permissions,
        });
        toast.success('SaaS team member created!');
      }
      setModalOpen(false);
      await loadTeam();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save team member.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdTarget || newPassword.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    setResettingPwd(true);
    try {
      await api.post(`/saas/team/${pwdTarget.userId}/reset-password`, { password: newPassword });
      toast.success('Password updated successfully.');
      setPwdTarget(null);
      setNewPassword('');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to reset password.');
    } finally {
      setResettingPwd(false);
    }
  };

  const handleDeleteMember = async (m: SaasMember) => {
    if (!window.confirm(`Remove ${m.firstName} (${m.email}) from the SaaS team?`)) {
      return;
    }
    try {
      await api.delete(`/saas/team/${m.userId}`);
      toast.success('Team member removed.');
      await loadTeam();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to remove team member.');
    }
  };

  const staffCount = members.filter((m) => !m.isOwner).length;
  const activeCount = members.filter((m) => m.status === 'active').length;

  return (
    <div className="w-full min-w-0 space-y-6">
      <PageHeader
        icon={<Shield className="w-5 h-5 text-blue-600 dark:text-blue-400" />}
        title="SaaS Team & Permission Manager"
        subtitle="Create staff accounts and toggle section permissions individually or with role presets"
        badge={`${staffCount} Staff`}
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={loadTeam}
              disabled={loading}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors inline-flex items-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add Team Member</span>
            </button>
          </div>
        }
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total SaaS Accounts</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">{members.length}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Active Members</div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{activeCount}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Permission Controls</div>
          <div className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1">{catalog.length}</div>
        </div>
      </div>

      {/* Team Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              SaaS Platform Operators
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Grant one manager combined permissions or split access by department at any time
            </p>
          </div>
        </div>

        {loading ? (
          <div className="py-12 flex justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 pr-4">Member &amp; Role Title</th>
                  <th className="py-3 px-4">Email &amp; Phone</th>
                  <th className="py-3 px-4">Access Scope</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 pl-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {members.map((m) => (
                  <tr key={m.userId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{`${m.firstName} ${m.lastName}`.trim() || m.email}</span>
                        {m.isOwner && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            OWNER
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{m.jobTitle}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200">{m.email}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{m.phone || '—'}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      {m.isOwner ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                          <Lock className="w-3.5 h-3.5" /> Full Unrestricted Access
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                          {m.permissions.length} / {catalog.length} permissions enabled
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      {m.status === 'active' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          <XCircle className="w-3.5 h-3.5" /> {m.status}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pl-4 text-right">
                      {m.isOwner ? (
                        <span className="text-xs text-slate-400">Protected</span>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                            title="Edit Permissions & Profile"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPwdTarget(m);
                              setNewPassword('');
                            }}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            title="Reset Password"
                          >
                            <Key className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMember(m)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            title="Remove Member"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <form
            onSubmit={handleSaveMember}
            className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
          >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingMember ? 'Edit SaaS Team Member & Permissions' : 'Add SaaS Team Member'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Choose a quick role preset or customize section checkboxes freely
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {/* Profile fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    First Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.firstName}
                    onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={form.lastName}
                    onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Job Title / Role Label
                  </label>
                  <input
                    type="text"
                    value={form.jobTitle}
                    onChange={(e) => setForm((p) => ({ ...p, jobTitle: e.target.value }))}
                    placeholder="e.g. NOC & Operations Manager"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Login Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                {!editingMember ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Initial Password (min 8 chars) *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={form.password}
                      onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Account Status
                    </label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as any }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Quick Presets */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>Quick Role Presets (One-Click Template)</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {presets.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      title={preset.description}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Granular Section Permissions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groupedSections.map(([sectionName, items]) => {
                  const visibleItems = items.filter(
                    (it) => callerIsOwner || it.code !== 'saas_manage_team',
                  );
                  if (visibleItems.length === 0) return null;
                  const allChecked = visibleItems.every((it) => form.permissions.includes(it.code));

                  return (
                    <div
                      key={sectionName}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/50 dark:bg-slate-950/40 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{sectionName}</span>
                        <button
                          type="button"
                          onClick={() => toggleSection(visibleItems)}
                          className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {allChecked ? 'Clear Section' : 'Select All'}
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        {visibleItems.map((perm) => (
                          <div key={perm.code} className="flex items-start gap-2.5">
                            <ModernCheckbox
                              checked={form.permissions.includes(perm.code)}
                              onChange={() => togglePermission(perm.code)}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                {perm.label}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {perm.description}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/30">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Selected: {form.permissions.length} permission(s)
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all active:scale-95 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save Member'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {pwdTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Reset Staff Password
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Set a new password for {pwdTarget.firstName} ({pwdTarget.email}). Existing active sessions will be signed out.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                New Password (min 8 characters)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPwdTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resettingPwd}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm disabled:opacity-50"
              >
                <Key className="w-4 h-4" />
                <span>{resettingPwd ? 'Updating...' : 'Update Password'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
