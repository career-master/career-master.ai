'use client';

import LegalPageShell from '@/components/LegalPageShell';

export default function ContactPage() {
  return (
    <LegalPageShell title="Contact Us">
      <p>
        We are happy to help students, parents, and institutions with quizzes, batches, and
        certifications.
      </p>
      <h2>Email</h2>
      <p>
        <a href="mailto:contact@careermaster.ai">contact@careermaster.ai</a>
      </p>
      <h2>What to include</h2>
      <ul>
        <li>Your registered email and institution / batch (if any)</li>
        <li>A short description of the issue or request</li>
        <li>Screenshots for technical problems when possible</li>
      </ul>
      <p>We typically respond within 1–2 business days.</p>
    </LegalPageShell>
  );
}
