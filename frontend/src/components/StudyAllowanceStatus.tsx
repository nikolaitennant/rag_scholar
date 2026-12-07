import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { readStudyAllowance, type StudyAllowance } from '../services/cloudStudyChat';

export function StudyAllowanceStatus({ user, busy = false }: { user: User; busy?: boolean }) {
  const [allowance, setAllowance] = useState<StudyAllowance | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setAllowance(null);
    setUnavailable(false);
    if (!busy) {
      readStudyAllowance(user, controller.signal).then(result => {
        if (!controller.signal.aborted) setAllowance(result);
      }).catch(() => { if (!controller.signal.aborted) setUnavailable(true); });
    }
    return () => controller.abort();
  }, [user, busy]);

  return <p aria-live="polite">{allowance ? <>
    <strong>{allowance.plan === 'owner' ? 'Owner allowance' : 'Your allowance'}</strong><br />
    {allowance.answersRemaining} of {allowance.answersPerDay} answers and {allowance.requestsRemaining} of {allowance.requestsPerDay} requests left today. Resets at midnight UTC.
    {allowance.sharedLimit && <><br /><strong>Source search is available.</strong> {allowance.sharedLimit === 'month'
      ? 'The shared AI allowance has reached its monthly limit. The next reset is the first of the month at 00:00 UTC.'
      : 'The shared AI allowance has reached its daily limit. The next reset is at 00:00 UTC.'}</>}
  </> : unavailable ? 'Reopen this section to check your allowance.' : 'Checking your allowance…'}</p>;
}
