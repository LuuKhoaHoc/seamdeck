import { ArrowLeft, ArrowRight, GitMerge, RotateCw, ThumbsUp, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useHost } from "../../host/context";
import { useT } from "../../i18n";
import { Markdown } from "../../kit/Markdown";
import { Confirm, useNotify } from "../../kit/overlay";
import { Avatar, Avatars, Label, MrGlyph, PipeGlyph } from "../../kit/visual";
import type { Thread } from "../issues";
import { type Approvals, type Job, type Mr, type Pipeline, type ReviewClient, isStaleSha, stages } from "../review";
import { Composer, DrawerShell, Prop, Threads, errText, fullDate, statusText } from "./drawer";

const short = (sha: string) => sha.slice(0, 8);
const retryable = (status: string) => status === "failed" || status === "canceled";

/** Jobs of one pipeline by stage; a job opens in the tracker. Retry when it failed or was canceled. */
export function PipelineJobs(props: { client: ReviewClient; id: string; status: string; write: boolean; onRetried?: (p: Pipeline) => void }) {
  const t = useT();
  const host = useHost();
  const notify = useNotify();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setJobs(null);
    props.client.jobs(props.id).then(setJobs, (e) => {
      setJobs([]);
      notify(t("drawer.failed", { message: errText(e) }), "error");
    });
  }, [props.client, props.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  const retry = async () => {
    setBusy(true);
    try {
      const p = await props.client.retry(props.id);
      notify(t("pipe.retried"));
      props.onRetried?.(p);
      load();
    } catch (e) {
      notify(t("drawer.failed", { message: errText(e) }), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sd-section">
      <div className="sd-section-head">
        <span>{t("pipe.jobs")}</span>
        {props.write && retryable(props.status) ? (
          <button type="button" className="sd-btn" disabled={busy} onClick={() => void retry()}>
            <RotateCw className="sd-icon" />
            {t("pipe.retry")}
          </button>
        ) : null}
      </div>
      {jobs === null ? (
        <div className="sd-skeleton sd-skeleton-block" />
      ) : jobs.length === 0 ? (
        <p className="sd-muted">{t("pipe.noJobs")}</p>
      ) : (
        stages(jobs).map((s) => (
          <div key={s.name} className="sd-stage">
            <div className="sd-stage-name">{s.name}</div>
            {s.jobs.map((j) => (
              <button key={j.id} type="button" className="sd-job" onClick={() => j.url && host.openUrl(j.url, true)}>
                <PipeGlyph status={j.status} tone={j.tone} />
                <span>{j.name}</span>
                <span className="sd-muted sd-num">{j.duration != null ? `${Math.round(j.duration)}s` : statusText(t, "pipe.status", j.status)}</span>
              </button>
            ))}
          </div>
        ))
      )}
    </section>
  );
}

export function PipelineDrawer(props: { pipeline: Pipeline; client: ReviewClient; write: boolean; onChange: (p: Pipeline) => void; onClose: () => void }) {
  const t = useT();
  const p = props.pipeline;
  return (
    <DrawerShell label={p.key} item={{ key: `${p.key} · ${p.ref}`, title: p.ref, url: p.url }} onClose={props.onClose}>
      <h2 className="sd-drawer-title">
        {p.ref} <span className="sd-muted sd-mono">{p.key}</span>
      </h2>
      <dl className="sd-props">
        <Prop label={t("drawer.status")}>
          <span className={`sd-pill sd-tone-${p.tone}`}>
            <PipeGlyph status={p.status} tone={p.tone} />
            {statusText(t, "pipe.status", p.status)}
          </span>
        </Prop>
        <Prop label={t("pipe.commit")}>
          <span className="sd-branch">{p.sha}</span>
        </Prop>
        {p.source ? <Prop label={t("pipe.source")}>{p.source}</Prop> : null}
        {p.user ? (
          <Prop label={t("pipe.by")}>
            <span className="sd-inline">
              <Avatar name={p.user} />
              {p.user}
            </span>
          </Prop>
        ) : null}
        <Prop label={t("drawer.created")}>{fullDate(p.createdAt)}</Prop>
      </dl>
      <PipelineJobs client={props.client} id={p.id} status={p.status} write={props.write} onRetried={props.onChange} />
      {props.write ? <p className="sd-hint">{t("pipe.cancelHint")}</p> : null}
    </DrawerShell>
  );
}

/**
 * One merge request. With write on: comment, approve or revoke, and merge. Merge is offered only
 * when GitLab reports the MR mergeable, asks first, sends the sha shown here and never sets
 * auto-merge; a push in between makes GitLab refuse (BR-W05, AC-W04).
 */
export function MrDrawer(props: { mr: Mr; client: ReviewClient; write: boolean; onChange: (m: Mr) => void; onClose: () => void }) {
  const t = useT();
  const host = useHost();
  const notify = useNotify();
  const { client, write } = props;
  const [mr, setMr] = useState(props.mr);
  const [approvals, setApprovals] = useState<Approvals | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [stale, setStale] = useState(false);
  const [showPipe, setShowPipe] = useState(false);

  useEffect(() => {
    setMr(props.mr);
    setStale(false);
    setShowPipe(false);
  }, [props.mr.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadSide = useCallback(() => {
    client.approvals(mr.id).then(setApprovals, () => setApprovals(null));
    setLoadingNotes(true);
    client
      .notes(mr.id)
      .then(setThreads, () => setThreads([]))
      .finally(() => setLoadingNotes(false));
  }, [client, mr.id]);
  useEffect(loadSide, [loadSide]);

  const update = (m: Mr) => {
    setMr(m);
    props.onChange(m);
  };

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      notify(t("drawer.failed", { message: errText(e) }), "error");
    } finally {
      setBusy(false);
    }
  };

  const merge = async () => {
    setBusy(true);
    try {
      await client.merge(mr);
      // Read it back before saying it is merged.
      const fresh = await client.getMr(mr.id);
      update(fresh);
      setConfirm(false);
      notify(fresh.state === "merged" ? t("mr.merged", { key: mr.key }) : t("mr.notMergeable", { status: statusText(t, "mr.status", fresh.status) }), fresh.state === "merged" ? "ok" : "error");
    } catch (e) {
      setConfirm(false);
      if (isStaleSha(e)) setStale(true);
      else notify(t("drawer.failed", { message: errText(e) }), "error");
    } finally {
      setBusy(false);
    }
  };

  const loadLatest = () =>
    run(async () => {
      update(await client.getMr(mr.id));
      setStale(false);
      loadSide();
    });

  const open = mr.state === "opened";
  const mergeable = open && mr.status === "mergeable";

  const foot =
    write && open ? (
      <>
        {approvals?.mine ? (
          <button type="button" className="sd-btn" disabled={busy} onClick={() => void run(async () => (await client.unapprove(mr), loadSide()))}>
            <Undo2 className="sd-icon" />
            {t("mr.revoke")}
          </button>
        ) : approvals?.can ? (
          <button
            type="button"
            className="sd-btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await client.approve(mr);
                notify(t("mr.approved"));
                loadSide();
              })
            }
          >
            <ThumbsUp className="sd-icon" />
            {t("mr.approve")}
          </button>
        ) : null}
        <span className="sd-toolbar-gap" />
        <button
          type="button"
          className="sd-btn sd-btn-merge"
          disabled={!mergeable || busy || stale}
          title={mergeable ? undefined : t("mr.notMergeable", { status: statusText(t, "mr.status", mr.status) })}
          onClick={() => setConfirm(true)}
        >
          <GitMerge className="sd-icon" />
          {t("mr.merge")}
        </button>
      </>
    ) : undefined;

  return (
    <DrawerShell label={mr.key} item={mr} onClose={props.onClose} foot={foot}>
      {stale ? (
        <div className="sd-notice sd-notice-warn sd-notice-row" role="alert">
          <p>{t("mr.newCommits")}</p>
          <button type="button" className="sd-btn" disabled={busy} onClick={() => void loadLatest()}>
            {t("drawer.loadLatest")}
          </button>
        </div>
      ) : null}
      {showPipe && mr.pipeline ? (
        <>
          <button type="button" className="sd-btn sd-btn-ghost" onClick={() => setShowPipe(false)}>
            <ArrowLeft className="sd-icon" />
            {mr.key}
          </button>
          <PipelineJobs client={client} id={mr.pipeline.id} status={mr.pipeline.status} write={write} />
        </>
      ) : (
        <>
          <h2 className="sd-drawer-title">{mr.title}</h2>
          <dl className="sd-props">
            <Prop label={t("drawer.status")}>
              <span className={`sd-pill sd-tone-${mr.state === "merged" ? "merged" : mr.tone}`}>
                <MrGlyph state={mr.state} draft={mr.draft} tone={mr.tone} />
                {statusText(t, "mr.status", mr.status)}
              </span>
            </Prop>
            <Prop label={t("mr.branches")}>
              <span className="sd-branch" title={mr.source}>
                {mr.source}
              </span>
              <ArrowRight className="sd-icon sd-icon-xs sd-muted" aria-label="→" />
              <span className="sd-branch" title={mr.target}>
                {mr.target}
              </span>
            </Prop>
            <Prop label={t("drawer.author")}>
              <span className="sd-inline">
                <Avatar name={mr.author} />
                {mr.author}
              </span>
            </Prop>
            <Prop label={t("mr.reviewers")}>
              {mr.reviewers.length ? (
                <span className="sd-inline">
                  <Avatars names={mr.reviewers} max={5} />
                  {mr.reviewers.join(", ")}
                </span>
              ) : (
                <span className="sd-muted">{t("drawer.none")}</span>
              )}
            </Prop>
            <Prop label={t("mr.approvals")}>
              {approvals === null ? (
                <span className="sd-muted">…</span>
              ) : (
                <span>
                  {approvals.by.length ? t("mr.approvedBy", { names: approvals.by.join(", ") }) : t("mr.noApprovals")}
                  {approvals.left > 0 ? <span className="sd-muted"> · {t("mr.approvalsLeft", { n: approvals.left })}</span> : null}
                </span>
              )}
            </Prop>
            <Prop label={t("mr.pipeline")}>
              {mr.pipeline ? (
                <button type="button" className="sd-btn sd-btn-ghost" onClick={() => setShowPipe(true)}>
                  <PipeGlyph status={mr.pipeline.status} tone={mr.pipeline.tone} />
                  {statusText(t, "pipe.status", mr.pipeline.status)}
                </button>
              ) : (
                <span className="sd-muted">{t("mr.noPipeline")}</span>
              )}
            </Prop>
            <Prop label={t("pipe.commit")}>
              <span className="sd-branch">{short(mr.sha)}</span>
            </Prop>
            {mr.labels.length ? (
              <Prop label={t("drawer.labels")}>
                {mr.labels.map((l) => (
                  <Label key={l} name={l} />
                ))}
              </Prop>
            ) : null}
          </dl>

          <section className="sd-section">
            <div className="sd-section-head">
              <span>{t("drawer.description")}</span>
            </div>
            {mr.body.trim() ? <Markdown text={mr.body} onLink={(u) => host.openUrl(u, true)} /> : <p className="sd-muted">{t("drawer.noDescription")}</p>}
          </section>

          <section className="sd-section">
            <div className="sd-section-head">
              <span>{t("drawer.activity")}</span>
            </div>
            <Threads threads={threads} loading={loadingNotes} />
            {write ? (
              <Composer
                onPost={async (body) => {
                  try {
                    await client.comment(mr, body);
                    notify(t("drawer.commented"));
                    loadSide();
                  } catch (e) {
                    notify(t("drawer.failed", { message: errText(e) }), "error");
                    throw e;
                  }
                }}
              />
            ) : null}
          </section>
          {!write ? <p className="sd-hint">{t("drawer.readOnly")}</p> : null}
        </>
      )}

      <Confirm
        open={confirm}
        title={t("mr.merge.title", { key: mr.key, target: mr.target })}
        confirmLabel={t("mr.merge")}
        cancelLabel={t("common.cancel")}
        kind="merge"
        busy={busy}
        onConfirm={() => void merge()}
        onCancel={() => setConfirm(false)}
      >
        <p>{t("mr.merge.body", { sha: short(mr.sha) })}</p>
        <p className="sd-muted">{t("mr.merge.noAuto")}</p>
      </Confirm>
    </DrawerShell>
  );
}
