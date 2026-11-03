'use client';

import LegalPageShell from '@/components/LegalPageShell';

export default function PrivacyPolicyPage() {
  return (
    <LegalPageShell title="Privacy Policy" updated="November 2026">
      <p>
        CareerMaster.AI (&quot;we&quot;, &quot;us&quot;) respects your privacy. This policy explains what personal
        information we collect, how we use it, and the choices you have.
      </p>
      <h2>Information we collect</h2>
      <ul>
        <li>Account details such as name, email, phone, and profile information you provide.</li>
        <li>Learning activity such as quiz attempts, scores, certificates, and progress.</li>
        <li>Technical data such as browser type, device, and approximate location (from IP).</li>
      </ul>
      <h2>How we use information</h2>
      <ul>
        <li>To create and manage your account and deliver quizzes, reports, and certificates.</li>
        <li>To personalize course recommendations and learning paths.</li>
        <li>To improve product quality, prevent abuse, and communicate important updates.</li>
      </ul>
      <h2>Sharing</h2>
      <p>
        We do not sell your personal data. We may share limited data with service providers (hosting,
        email, analytics, payments) under confidentiality obligations, or when required by law.
      </p>
      <h2>Data retention &amp; security</h2>
      <p>
        We retain account and learning records while your account is active and as needed for legal
        and educational records. We use industry-standard safeguards to protect your data.
      </p>
      <h2>Your rights</h2>
      <p>
        You may request access, correction, or deletion of your personal data by contacting{' '}
        <a href="mailto:contact@careermaster.ai">contact@careermaster.ai</a>.
      </p>
      <h2>Contact</h2>
      <p>
        Questions about this policy: <a href="mailto:contact@careermaster.ai">contact@careermaster.ai</a>
      </p>
    </LegalPageShell>
  );
}
