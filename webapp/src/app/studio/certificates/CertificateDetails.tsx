import { certificateSection, certificateTiers, certificateTitle, contributionTotal, type CertificateAward, type EvidenceArticle } from '@/lib/certificate-policy';

export default function CertificateDetails({ award, evidence }: { award: CertificateAward; evidence: EvidenceArticle[] }) {
  const { request } = award;
  const division = request.type === 'section_editor' ? certificateSection(request.scope).division : undefined;
  return <div className="space-y-3">
    <p className="text-lg font-semibold">{award.recipient}</p>
    <p>{certificateTitle(request)}</p>
    {request.type === 'author_section' && <p>{request.scope}</p>}
    {division && <p>{division} Division</p>}
    {request.type === 'author_overall' && <p>Across the library</p>}
    {'tier' in request && <details open>
      <summary>{contributionTotal(evidence)} significant article contributions · {certificateTiers[request.tier].minimum} required</summary>
      <ul className="list-disc pl-6 mt-2">
        {evidence.map(article => <li key={article.path}>{article.title} · {article.credit ?? 1} credit</li>)}
      </ul>
    </details>}
  </div>;
}
