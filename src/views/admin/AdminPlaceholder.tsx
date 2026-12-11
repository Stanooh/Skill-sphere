'use client';

import { useState, type FormEvent } from 'react';
import { useAuth } from '@/context/AuthContext';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { NotificationsPage } from '@/views/NotificationsPage';
import { useToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/network';

export function AdminNotificationsPage() {
  return <NotificationsPage />;
}

export function AdminSettingsPage() {
  const { user, refreshUser } = useAuth();
  if (user?.role !== 'admin') return null;
  return <AdminAccountSettings key={user.id} name={user.name} email={user.email} refreshUser={refreshUser} />;
}

function AdminAccountSettings({ name, email, refreshUser }: {
  name: string;
  email: string;
  refreshUser: () => Promise<void>;
}) {
  const { show } = useToast();
  const [displayName, setDisplayName] = useState(name);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const trimmedName = displayName.trim();
    if (!trimmedName || trimmedName.length > 100) {
      setMessage('Enter a name of 1 to 100 characters.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const { data: savedName, error } = await createClient().rpc('update_admin_display_name', { p_name: trimmedName });
      if (error || typeof savedName !== 'string') throw new Error(error?.message ?? 'Could not save your display name.');
      setDisplayName(savedName);
      await refreshUser();
      setMessage('Display name saved.');
      show('Display name saved.', 'success');
    } catch (error) {
      const errorMessage = getErrorMessage(error, 'Could not save your display name.');
      setMessage(errorMessage);
      show(errorMessage, 'error');
    } finally { setSaving(false); }
  }

  return (
    <DashboardLayout>
      <PageHeader title="Account settings" description="Manage your administrator profile." />
      <form onSubmit={save} className="card w-full max-w-xl space-y-4 p-4 sm:p-6">
        <Input label="Display name" name="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)}
          maxLength={100} required disabled={saving} />
        <Input label="Account email" id="admin-account-email" value={email} readOnly />
        <Button type="submit" className="w-full sm:w-auto" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
        {message && <p role="status" className="text-sm">{message}</p>}
      </form>
    </DashboardLayout>
  );
}
