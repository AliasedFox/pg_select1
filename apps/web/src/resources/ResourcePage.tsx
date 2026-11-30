import {
  ArrowUpRightIcon,
  BriefcaseIcon,
  CircleDotIcon,
  GitPullRequestIcon,
  type LucideIcon,
  MailIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { IllustratedPage } from "@/components/illustrations/Illustration";
import { Button } from "@/components/ui/button";

import { ALIASEDFOX_URL, REPO_URL, type Resource, SUPPORT_EMAIL } from "./resources";

/**
 * Shows a page about pg_select1: the FAQ, Support, Careers or About, or for one that isn't written
 * yet only its title and what it'll hold.
 */
export function ResourcePage({ resource }: { resource: Resource }) {
  if (resource.path === "/faq") return <FaqPage />;
  if (resource.path === "/support") return <SupportPage />;
  if (resource.path === "/careers") return <CareersPage />;
  if (resource.path === "/about") return <AboutPage />;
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
    <IllustratedPage>
      <div>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </IllustratedPage>
  );
}

// The questions people ask about pg_select1 before they run it, each with a short answer.
const FAQS = [
  {
    question: "What is pg_select1?",
    answer:
      "An open-source explorer and alerting tool for PostgreSQL that you run yourself, on a laptop against your local database or on a server against production.",
  },
  {
    question: "Which databases does it work with?",
    answer: "PostgreSQL, and only PostgreSQL.",
  },
  {
    question: "Is it safe to point at production?",
    answer:
      "Connections are read-only unless an admin marks one writable. Every query runs in a read-only transaction, with a timeout and a cap on the rows it returns.",
  },
  {
    question: "How are database passwords kept?",
    answer:
      "Encrypted in pg_select1's own database, and decrypted only in the server's memory to connect. They're never logged or sent to the browser.",
  },
  {
    question: "Can one query read several databases?",
    answer:
      "Yes, through postgres_fdw, where pg_select1's Postgres has it. Where it doesn't, like Render's managed Postgres, queries across databases are off and everything else works.",
  },
  {
    question: "What does it need to run?",
    answer:
      "Only a PostgreSQL database of its own. It ships as a Docker image and as a single executable, with no Redis, queue or other service.",
  },
  {
    question: "How do people sign up?",
    answer:
      "They don't: admins invite them from the Users page, and pass on the link to set a password. pg_select1 doesn't send email.",
  },
  {
    question: "Does it send alerts?",
    answer:
      "Alerts are on the way: a SQL query and a condition, run on a schedule, notifying Slack or a webhook when the condition is met and again when it's resolved.",
  },
  {
    question: "What does it cost?",
    answer: "Nothing. pg_select1 is open source, under the Apache 2.0 license.",
  },
];

// The FAQ, as a list of questions and their answers.
function FaqPage() {
  return (
    <ResourceLayout title="FAQ" description="Answers to common questions about pg_select1.">
      <dl className="grid gap-5 text-sm">
        {FAQS.map(({ question, answer }) => (
          <div key={question} className="grid gap-1">
            <dt className="font-medium">{question}</dt>
            <dd className="text-muted-foreground">{answer}</dd>
          </div>
        ))}
      </dl>
    </ResourceLayout>
  );
}

// Support, which sends bugs and ideas to the issues on GitHub, and anything else to AliasedFox by
// email.
function SupportPage() {
  return (
    <ResourceLayout title="Support" description="Where to get help with pg_select1.">
      <Invitation
        icon={CircleDotIcon}
        title="Found a bug, or have an idea?"
        description="Open an issue on GitHub, or add to one that's already there. That's where pg_select1's work is planned, in the open."
      >
        <Button asChild>
          <a href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">
            See issues on GitHub <ArrowUpRightIcon />
          </a>
        </Button>
      </Invitation>
      <Invitation
        icon={MailIcon}
        title="Anything else?"
        description="For questions about running pg_select1, or anything you'd rather not post in public, email us."
      >
        <Button asChild variant="outline">
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
        </Button>
      </Invitation>
    </ResourceLayout>
  );
}

// About, on what pg_select1 is for and who makes it, with links to its source and AliasedFox.
function AboutPage() {
  return (
    <ResourceLayout
      title="About pg_select1"
      description="An open-source explorer and alerting tool for PostgreSQL."
    >
      <div className="grid gap-4 text-sm text-muted-foreground">
        <p>
          pg_select1 is one tool for looking at the data in your PostgreSQL databases, whether it's
          your local database while you develop or production when you need to know what's really
          going on. On top of exploring, it lets you save queries, build dashboards and, soon, set
          alerts that tell you when your data does something it shouldn't.
        </p>
        <p>
          It sits between a lightweight database browser and a full BI stack: quick to start on a
          laptop, with the guardrails a production database needs, and nothing to run but Postgres.
        </p>
        <p>
          It's made by AliasedFox, a small team, and built in the open under the Apache 2.0 license.
          It's in early development, so expect it to change.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            Source on GitHub <ArrowUpRightIcon />
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href={ALIASEDFOX_URL} target="_blank" rel="noreferrer">
            AliasedFox <ArrowUpRightIcon />
          </a>
        </Button>
      </div>
    </ResourceLayout>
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
