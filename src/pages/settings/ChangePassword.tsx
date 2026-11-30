import { useState } from 'react';
import { api } from '@/lib/api';
import { Field, Input, Modal, Spinner, useToast } from '@/components/ui';

export function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const mismatch = confirm.length > 0 && next !== confirm;
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/auth/password', { current, next });
      toast.success('Password changed', 'Other devices have been signed out.');
      setCurrent(''); setNext(''); setConfirm('');
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Change password" size="sm" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || !current || next.length < 8 || mismatch} onClick={save}>{busy && <Spinner />}Update password</button>
    </>}>
      <div className="space-y-3">
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password" hint="At least 8 characters."><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Field label="Confirm new password" error={mismatch ? 'Passwords do not match' : undefined}><Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
