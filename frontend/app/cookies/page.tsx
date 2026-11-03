'use client';

import LegalPageShell from '@/components/LegalPageShell';

export default function CookiePolicyPage() {
  return (
    <LegalPageShell title="Cookie Policy" updated="November 2026">
      <p>
        CareerMaster.AI uses cookies and similar technologies to keep you signed in, remember
        preferences, and understand how the site is used.
      </p>
      <h2>What are cookies?</h2>
      <p>
        Cookies are small text files stored on your device. They help the site work correctly and
        improve your experience.
      </p>
      <h2>Types we use</h2>
      <ul>
        <li>
          <strong>Essential:</strong> authentication, security, and core navigation.
        </li>
        <li>
          <strong>Preferences:</strong> settings such as dark mode.
        </li>
        <li>
          <strong>Analytics:</strong> aggregated usage metrics to improve features (when enabled).
        </li>
      </ul>
      <h2>Managing cookies</h2>
      <p>
        You can control cookies through your browser settings. Blocking essential cookies may prevent
        login or quiz features from working.
      </p>
      <h2>Contact</h2>
      <p>
        Questions: <a href="mailto:contact@careermaster.ai">contact@careermaster.ai</a>
      </p>
    </LegalPageShell>
  );
}
