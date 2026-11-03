'use client';

import LegalPageShell from '@/components/LegalPageShell';

export default function TermsOfServicePage() {
  return (
    <LegalPageShell title="Terms of Service" updated="November 2026">
      <p>
        By accessing CareerMaster.AI you agree to these Terms of Service. If you do not agree, please
        do not use the platform.
      </p>
      <h2>Accounts</h2>
      <ul>
        <li>You must provide accurate registration information and keep your credentials secure.</li>
        <li>You are responsible for activity that occurs under your account.</li>
        <li>Institutions may manage student access through batches and course assignments.</li>
      </ul>
      <h2>Acceptable use</h2>
      <ul>
        <li>Do not cheat, share quiz answers unlawfully, or attempt to disrupt the service.</li>
        <li>Do not upload unlawful, harmful, or infringing content.</li>
        <li>During proctored quizzes, follow on-screen rules (including tab-switch limits).</li>
      </ul>
      <h2>Content &amp; certificates</h2>
      <p>
        Course content, quizzes, and branding remain our intellectual property (or our licensors’).
        Certificates issued through the platform reflect recorded performance and may be verified
        publicly by certificate number.
      </p>
      <h2>Subscriptions &amp; payments</h2>
      <p>
        Paid plans, if offered, are billed according to the pricing shown at purchase. Refunds follow
        the policy communicated at checkout or by your institution.
      </p>
      <h2>Disclaimer</h2>
      <p>
        The platform is provided &quot;as is&quot;. We do not guarantee specific exam results. Learning
        outcomes depend on individual effort and external exam conditions.
      </p>
      <h2>Contact</h2>
      <p>
        Legal questions: <a href="mailto:contact@careermaster.ai">contact@careermaster.ai</a>
      </p>
    </LegalPageShell>
  );
}
