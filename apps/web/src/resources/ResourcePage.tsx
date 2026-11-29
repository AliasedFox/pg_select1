import { ArrowUpRightIcon, BriefcaseIcon, GitPullRequestIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { ALIASEDFOX_URL, REPO_URL, type Resource } from "./resources";

/**
 * Shows a page about pg_select1: Careers, or for the others only their title and what they'll
 * hold, until they're written.
 */
export function ResourcePage({ resource }: { resource: Resource }) {
  if (resource.path === "/careers") return <CareersPage />;
  return <ResourceLayout title={resource.label} description={`${resource.description}.`} />;
}

// A page's title and what it's about, over what it says, in one column.
function ResourceLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid max-w-xl gap-6">
      <div>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}

// Careers, which points to AliasedFox's open roles, and asks anyone who'd like to work on
// pg_select1 without a job to contribute on GitHub.
function CareersPage() {
  return (
    <ResourceLayout
      title="Careers"
      description="pg_select1 is an open-source explorer and alerting tool for PostgreSQL, made by a small team."
    >
      <Invitation
        icon={BriefcaseIcon}
        title="pg_select1 is made by AliasedFox."
        description="Our open roles, for pg_select1 and more, are on AliasedFox's site."
      >
        <Button asChild>
          <a href={ALIASEDFOX_URL} target="_blank" rel="noreferrer">
            See open roles <ArrowUpRightIcon />
          </a>
        </Button>
      </Invitation>
      <Invitation
        icon={GitPullRequestIcon}
        title="Help build it in the open."
        description="pg_select1 is open source, under the Apache 2.0 license. Pick an issue, or open one for what you'd like to add, and send a pull request."
      >
        <Button asChild variant="outline">
          <a href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">
            See issues on GitHub <ArrowUpRightIcon />
          </a>
        </Button>
      </Invitation>
    </ResourceLayout>
  );
}

// One way to work on pg_select1, in a dashed box like the app's empty lists, with a link to it.
function Invitation({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="grid justify-items-center gap-4 rounded-lg border border-dashed p-8 text-center">
      <div className="flex size-10 items-center justify-center rounded-lg bg-muted">
        <Icon className="size-5" />
      </div>
      <div className="grid gap-1">
        <h2 className="font-medium">{title}</h2>
        <p className="text-sm text-balance text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}
