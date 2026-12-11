import type { Check } from "@schema/Check";
import { BookOpen, ExternalLink, FileText, ListChecks, MessageSquarePlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useHost } from "../host/context";
import { useT } from "../i18n";
import { useNotify } from "../kit/overlay";
import { CheckRow, topicTitle, useHand, useProject } from "./InsightPage";
import { type TopicFile, checklist, count, insightApi, live, loadEnvs, reportMarkdown, shortSha, shown, staleAgainst, verifyPrompt } from "./model";

/**
 * The Insight of an issue or MR in Work (BR-N09): topics whose `refs` name it, their checks with
 * evidence, and in the Review lens what needs a new look against the MR's head (BR-N08).
 */
export function InsightForRef(props: { refs: string[]; head?: string | null; mr?: { key: string; branch: string; sha: string; url: string } | null }) {
  const t = useT();
  const host = useHost();
  const notify = useNotify();
  const hand = useHand();
  const [project] = useProject();
  const api = useMemo(() => (project ? insightApi(host, project) : null), [host, project]);
  const [topics, setTopics] = useState<TopicFile[] | null>(null);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const key = props.refs.join("|");

  useEffect(() => {
    if (!api || !props.refs.length) return;
    let alive = true;
    Promise.all(props.refs.map((r) => api.forRef(r).then((x) => x.topics, () => [] as TopicFile[]))).then((lists) => {
      if (!alive) return;
      const seen = new Map<string, TopicFile>();
      for (const l of lists) for (const x of l) seen.set(x.file, x);
      setTopics([...seen.values()]);
    });
    return () => {
      alive = false;
    };
  }, [api, key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!topics?.length) return null;
  const topic = topics[0] as TopicFile;
  const checks = live(topic.insight);
  const head = props.head ?? null;
  const old = (c: Check) => staleAgainst(c, head) === true;
  const order = (c: Check) => (shown(c) === "fail" ? 0 : old(c) ? 1 : shown(c) === "not_verified" ? 2 : 3);
  const sorted = [...checks].sort((a, b) => order(a) - order(b));
  const n = count(checks);
  const fresh = checks.filter((c) => staleAgainst(c, head) === false).length;
  const nOld = checks.filter(old).length;
  const todo = checks.filter((c) => shown(c) !== "pass" || old(c));
  const envs = project ? loadEnvs(project) : { list: [], pick: "" };
  const env = envs.list.find((e) => e.name === envs.pick) ?? null;
  const o = { file: `docs/insights/${topic.file}`, env, mr: props.mr ?? null };
  const title = topicTitle(topic);
  const label = props.mr?.key ?? props.refs[0] ?? "";
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => notify(t("drawer.copied")));
  const shownRows = all ? sorted : sorted.slice(0, 6);

  return (
    <section className="sd-section sd-ins-ref" aria-label={t("ins.forRef")}>
      <h3 className="sd-section-title">
        <BookOpen className="sd-icon sd-muted" />
        {t("ins.forRef")}
        <span className="sd-nav-count">{checks.length}</span>
      </h3>
      <div className="sd-ins-refcard">
        <p className="sd-ins-refhead">
          <b>{title}</b>
          <span className="sd-muted">{t("ins.statsChecks", { pass: n.pass, fail: n.fail, nv: n.not_verified })}</span>
        </p>
        {head ? (
          <p className="sd-muted">
            {t("ins.onHead", { sha: shortSha(head), fresh, n: checks.length })}
            {nOld ? <span className="sd-tone-warn"> · {t("ins.nOld", { n: nOld })}</span> : null}
          </p>
        ) : null}
        <ul className="sd-ins-list">
          {shownRows.map((c) => (
            <CheckRow
              key={c.id}
              c={c}
              open={open.has(c.id)}
              staleLabel={t("ins.recheck")}
              stale={old(c) ? { stale: true, reason: t("ins.olderCommit", { sha: shortSha(c.commit) }), changed: [] } : undefined}
              onToggle={() =>
                setOpen((s) => {
                  const x = new Set(s);
                  x.has(c.id) ? x.delete(c.id) : x.add(c.id);
                  return x;
                })
              }
            />
          ))}
        </ul>
        {sorted.length > 6 ? (
          <button type="button" className="sd-linkbtn" onClick={() => setAll((a) => !a)}>
            {all ? t("ins.showLess") : t("ins.andMore", { n: sorted.length - 6 })}
          </button>
        ) : null}
        <div className="sd-row-end sd-wrap">
          {todo.length ? (
            <button type="button" className="sd-btn sd-btn-primary" title={t("ins.handHint")} onClick={() => void hand(verifyPrompt(topic.insight.topic, todo, o))}>
              <MessageSquarePlus className="sd-icon" />
              {t("ins.askVerify", { n: todo.length })}
            </button>
          ) : null}
          <button type="button" className="sd-btn" onClick={() => void copy(reportMarkdown(topic.insight.topic, sorted, { heading: `### QC report: ${title} (${label})`, commit: head, env: env?.name }))}>
            <FileText className="sd-icon" />
            {t("ins.copyQc")}
          </button>
          <button type="button" className="sd-btn" onClick={() => void copy(checklist(topic.insight.topic, sorted, `### QC checklist: ${title} (${label})`))}>
            <ListChecks className="sd-icon" />
            {t("ins.copyChecklistShort")}
          </button>
          <a className="sd-btn sd-btn-ghost" href={`#/insight?topic=${encodeURIComponent(topic.dir)}&tab=checks`}>
            <ExternalLink className="sd-icon" />
            {t("ins.openInInsight")}
          </a>
        </div>
        {topics.length > 1 ? <p className="sd-muted">{t("ins.alsoTopics", { topics: topics.slice(1).map(topicTitle).join(", ") })}</p> : null}
      </div>
    </section>
  );
}
