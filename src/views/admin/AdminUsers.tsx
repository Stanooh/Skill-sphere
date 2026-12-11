'use client';

import { useEffect, useState, useCallback } from 'react';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { Modal } from '@/components/ui/Modal';
import { Search, Trash2, Users, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { getAdminAllUsers, adminDeleteUser } from '@/services/adminService';
import type { AdminDeleteUserResult, AdminProfile } from '@/services/adminService';
import { getErrorMessage } from '@/lib/network';

interface RemovalNotice {
  userId: string;
  name: string;
  accountStatus: 'removed' | 'not_removed' | 'indeterminate';
  alreadyRemoved: boolean;
  notificationStatus: 'queued' | 'failed' | 'indeterminate' | 'not_sent';
  notificationMessage: string;
  notificationRetryable: boolean;
  canRetryRemoval: boolean;
  canReconcile: boolean;
}

export function AdminUsersPage() {
  const { show } = useToast();
  const [users, setUsers] = useState<AdminProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'all' | 'learner' | 'mentor' | 'admin'>('all');
  const [query, setQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [removalNotice, setRemovalNotice] = useState<RemovalNotice | null>(null);
  const [retryingNotification, setRetryingNotification] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminAllUsers();
      setUsers(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load users. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getAdminAllUsers();
        if (active) setUsers(data);
      } catch (err) {
        if (active) setError(getErrorMessage(err, 'Could not load users. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, []);

  const filtered = users
    .filter((u) => tab === 'all' || u.role === tab)
    .filter((u) => {
      if (!query) return true;
      const q = query.toLowerCase();
      return (
        (u.fullName ?? '').toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });

  const noticeHasIssue = !!removalNotice && (
    removalNotice.accountStatus !== 'removed'
    || removalNotice.notificationStatus !== 'queued'
  );
  const noticeActionLabel = !removalNotice
    ? null
    : removalNotice.accountStatus === 'not_removed' && removalNotice.canRetryRemoval
      ? 'Retry removal'
      : removalNotice.accountStatus === 'indeterminate' && removalNotice.canReconcile
        ? 'Reconcile status'
        : removalNotice.accountStatus === 'removed'
          && removalNotice.notificationStatus === 'failed'
          && removalNotice.notificationRetryable
            ? 'Retry email'
            : null;
  const isRemovalBlocked = (userId: string) => removalNotice?.userId === userId
    && removalNotice.accountStatus === 'indeterminate';

  const applyRemovalResult = (userId: string, name: string, result: AdminDeleteUserResult) => {
    if (result.accountStatus === 'removed') {
      setUsers((prev) => prev.filter((user) => user.id !== userId));
    }
    setRemovalNotice({
      userId,
      name,
      accountStatus: result.accountStatus,
      alreadyRemoved: result.alreadyRemoved,
      notificationStatus: result.notificationStatus,
      notificationMessage: result.notificationMessage,
      notificationRetryable: result.notificationRetryable,
      canRetryRemoval: result.canRetryRemoval,
      canReconcile: result.canReconcile,
    });

    if (result.accountStatus === 'removed' && result.notificationStatus === 'queued') {
      show(result.alreadyRemoved
        ? 'Account was already removed; its notification email is queued.'
        : 'Account removed; notification email is queued.', 'success');
    } else {
      show(result.notificationMessage, 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const { data, error: err } = await adminDeleteUser(deleteTarget.id);
    setDeleting(false);
    if (err || !data) {
      show(`Error removing user: ${err ?? 'Could not confirm the account-removal result.'}`, 'error');
    } else {
      applyRemovalResult(deleteTarget.id, deleteTarget.name, data);
    }
    setDeleteTarget(null);
  };

  const handleNoticeAction = async () => {
    if (!removalNotice || retryingNotification) return;
    const action = removalNotice.accountStatus === 'not_removed'
      || (removalNotice.accountStatus === 'removed'
        && removalNotice.notificationStatus === 'failed'
        && removalNotice.notificationRetryable)
      ? 'remove'
      : 'reconcile';
    setRetryingNotification(true);
    const { data, error: err } = await adminDeleteUser(removalNotice.userId, action);
    setRetryingNotification(false);
    if (err || !data) {
      show(err ?? 'Could not verify the account-removal result.', 'error');
      return;
    }
    applyRemovalResult(removalNotice.userId, removalNotice.name, data);
  };

  return (
    <DashboardLayout>
      <PageHeader title="User management" description="Find accounts and review roles across the platform." />

      {removalNotice && (
        <div
          className={`card mb-5 flex flex-col gap-3 border p-4 sm:flex-row sm:items-center ${
            noticeHasIssue
              ? 'border-red-300 bg-red-50'
              : 'border-brand-200 bg-brand-50/50'
          }`}
          role={noticeHasIssue ? 'alert' : 'status'}
          aria-live="polite"
        >
          {noticeHasIssue
            ? <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            : <CheckCircle2 className="h-5 w-5 shrink-0 text-brand-800" aria-hidden="true" />}
          <div className="min-w-0 flex-1">
            <p className="break-words font-semibold text-ink [overflow-wrap:anywhere]">
              {removalNotice.accountStatus === 'indeterminate'
                ? 'Removal status is indeterminate.'
                : removalNotice.accountStatus === 'not_removed'
                  ? `${removalNotice.name} was not removed.`
                  : removalNotice.alreadyRemoved
                    ? 'This account was already removed.'
                    : `${removalNotice.name} was removed successfully.`}
            </p>
            <p className="break-words text-sm text-ink-500">{removalNotice.notificationMessage}</p>
          </div>
          {noticeActionLabel && (
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 w-full shrink-0 sm:w-auto"
              disabled={retryingNotification}
              onClick={() => void handleNoticeAction()}
            >
              {retryingNotification ? <Loader2 className="h-4 w-4 animate-spin" /> : noticeActionLabel}
            </Button>
          )}
        </div>
      )}

      {error && (
        <div className="card mb-5 flex items-center gap-3 border-red-800 p-4" role="alert">
          <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          <div>
            <p className="font-semibold text-ink">Failed to load users</p>
            <p className="text-sm text-ink-400">{error}</p>
          </div>
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void loadUsers()}>
            Retry
          </Button>
        </div>
      )}

      <div className="card mb-5 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-300" aria-hidden="true" />
          <input
            className="input pl-10"
            aria-label="Search users by name, email, or role"
            placeholder="Search by name, email, or role…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div role="group" aria-label="Filter users by role" className="flex gap-1 overflow-x-auto rounded-lg bg-ink-50 p-1">
          {(['all', 'learner', 'mentor', 'admin'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={`min-h-10 shrink-0 rounded-md px-3 py-2 text-sm font-medium capitalize outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${tab === t ? 'bg-ink-800 text-ink shadow-sm' : 'text-ink-400 hover:text-ink'}`}
            >
              {t === 'all' ? 'All' : `${t}s`}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-2 p-8 text-ink-400" role="status">
          <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading users…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState icon={<Users className="w-6 h-6" />} title="No users found" description="Try a different search or filter." />
        </div>
      ) : (
        <>
          <ul className="space-y-3 md:hidden">
            {filtered.map((user) => (
              <li key={user.id} className="card flex items-start gap-3 p-4">
                <Avatar src={user.avatarUrl ?? undefined} name={user.fullName ?? user.email} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{user.fullName ?? '—'}</p>
                  <p className="mt-0.5 break-all text-xs text-ink-400">{user.email}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge variant={user.role === 'admin' ? 'brand' : user.role === 'mentor' ? 'gray' : 'outline'}>
                      {user.role}
                    </Badge>
                    <span className="text-xs text-ink-400">Joined {new Date(user.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
                {user.role !== 'admin' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={isRemovalBlocked(user.id)
                      ? `Removal status for ${user.fullName ?? user.email} is indeterminate`
                      : `Remove ${user.fullName ?? user.email}`}
                    disabled={isRemovalBlocked(user.id)}
                    onClick={() => setDeleteTarget({ id: user.id, name: user.fullName ?? user.email })}
                    className="min-h-11 min-w-11 shrink-0 text-red-500 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-hidden md:block">
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full min-w-[44rem]">
              <thead>
                <tr className="border-b border-ink-200 bg-ink-50">
                  <th className="text-left text-xs font-semibold text-ink-400 uppercase tracking-wider px-4 py-3">User</th>
                  <th className="text-left text-xs font-semibold text-ink-400 uppercase tracking-wider px-4 py-3">Email</th>
                  <th className="text-left text-xs font-semibold text-ink-400 uppercase tracking-wider px-4 py-3">Role</th>
                  <th className="text-left text-xs font-semibold text-ink-400 uppercase tracking-wider px-4 py-3 hidden md:table-cell">Joined</th>
                  <th className="text-right text-xs font-semibold text-ink-400 uppercase tracking-wider px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar src={u.avatarUrl ?? undefined} name={u.fullName ?? u.email} size="sm" />
                        <span className="text-sm font-medium text-ink">{u.fullName ?? '—'}</span>
                      </div>
                    </td>
                    <td className="break-all px-4 py-3 text-sm text-ink-400">{u.email}</td>
                    <td className="px-4 py-3">
                      <Badge variant={u.role === 'admin' ? 'brand' : u.role === 'mentor' ? 'gray' : 'outline'}>
                        {u.role}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-sm text-ink-400 hidden md:table-cell">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {u.role !== 'admin' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={isRemovalBlocked(u.id)
                            ? `Removal status for ${u.fullName ?? u.email} is indeterminate`
                            : `Remove ${u.fullName ?? u.email}`}
                          disabled={isRemovalBlocked(u.id)}
                          onClick={() => setDeleteTarget({ id: u.id, name: u.fullName ?? u.email })}
                          className="min-h-11 min-w-11 text-red-500 hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <div className="border-t border-ink-200 px-4 py-3 text-xs text-ink-400">
            Showing {filtered.length} of {users.length} users
            </div>
          </div>
        </>
      )}

      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Remove User" size="sm">
        <p className="text-sm text-ink-400 mb-5">
          Are you sure you want to remove <span className="break-words font-semibold text-ink [overflow-wrap:anywhere]">{deleteTarget?.name}</span>?
          This will delete their profile and all associated data. This action cannot be undone.
        </p>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <Button variant="secondary" className="w-full sm:w-auto sm:flex-1" onClick={() => setDeleteTarget(null)} disabled={deleting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            className="w-full bg-red-600 hover:bg-red-700 sm:w-auto sm:flex-1"
            onClick={() => void handleDelete()}
            disabled={deleting}
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Remove User'}
          </Button>
        </div>
      </Modal>
    </DashboardLayout>
  );
}
