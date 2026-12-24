import { BRAND_NAME } from "@/lib/brand";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getLoyaltyAccrualText } from "@/lib/settings";
import { notFound } from "next/navigation";
import { LegalPage } from "@/components/legal/LegalPage";
import { legalDocuments, legalSlugs } from "@/lib/legal-content";

export function generateStaticParams() {
  return legalSlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const document = legalDocuments[slug];

  return document
    ? { title: `${document.title} | ${BRAND_NAME}`, description: document.subtitle }
    : {};
}

export default async function LegalDocumentPage({
  params
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const document = legalDocuments[slug];

  if (!document) {
    notFound();
  }

  if (slug === "loyalty") {
    await connection();
    const terms = await getLoyaltyAccrualText();
    const sections = document.sections.map((section) => section.showLoyaltyAccrual
      ? { ...section, paragraphs: [terms] }
      : section);
    return <LegalPage document={{ ...document, sections }} />;
  }
  return <LegalPage document={document} />;
}
