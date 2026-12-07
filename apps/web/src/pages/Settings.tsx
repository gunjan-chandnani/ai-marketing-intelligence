import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { formatDate, type ClientInput, type Source } from "@ami/shared";
import { useClient, useMe } from "../app/context";
import { ClientForm } from "../components/ClientForm";
import { Button, Card, ErrorNote, EvidenceTag, Field, PageHeader } from "../components/ui";
import { api, today } from "../lib/api";

export function Settings() {
  const client = useClient();
  const { readOnly } = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const base = `/clients/${client.id}`;
  const [kind, setKind] = useState<Source["kind"]>("client_statement");
  const refresh = () => queryClient.invalidateQueries();

  const sources = useQuery({ queryKey: ["sources", client.id], queryFn: () => api.get<Source[]>(`${base}/sources`) });
  const save = useMutation({ mutationFn: (input: ClientInput) => api.patch(base, input), onSuccess: refresh });
  const add = useMutation({ mutationFn: (body: unknown) => api.post(`${base}/sources`, body), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.delete(`${base}/sources/${id}`), onSuccess: refresh });
  const archive = useMutation({
    mutationFn: () => api.post(`${base}/archive`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      navigate("/");
    },
  });

  const submitSource = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    add.mutate({ ...data, url: data.url || undefined }, { onSuccess: () => form.reset() });
  };

  return (
    <>
      <PageHeader title="Profile & sources" description="Context the advisor can draw on." />
      <div className="space-y-4">
        <Card title="Business profile">
          <ClientForm initial={client} submitLabel="Save profile" busy={save.isPending} error={save.error} disabled={readOnly} onSubmit={save.mutate} />
          {save.isSuccess && (
            <p role="status" className="mt-2 text-sm text-good">
              Saved.
            </p>
          )}
        </Card>

        <Card title="Sourced information">
          <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
            <EvidenceTag type="sourced" /> means someone said it, with a name and date. It does not mean it has been verified.
          </p>
          <ul className="divide-y divide-line">
            {sources.data?.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{s.title}</p>
                  <p>“{s.quote}”</p>
                  <p className="text-muted">
                    {s.statedBy || (s.kind === "web" ? "Web page" : "Client")} · {formatDate(s.statedOn)}
                    {s.url && (
                      <a href={s.url} target="_blank" rel="noreferrer noopener" className="ml-2 break-all text-accent underline">
                        {s.url}
                      </a>
                    )}
                  </p>
                </div>
                {!readOnly && (
                  <Button variant="ghost" aria-label={`Delete source: ${s.title}`} onClick={() => remove.mutate(s.id)}>
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {sources.data?.length === 0 && <p className="text-sm text-muted">Nothing recorded yet.</p>}
          <ErrorNote error={sources.error ?? remove.error} />

          {!readOnly && (
            <form onSubmit={submitSource} className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
              <Field label="Type">
                <select className="field" name="kind" value={kind} onChange={(e) => setKind(e.target.value as Source["kind"])}>
                  <option value="client_statement">Client statement</option>
                  <option value="web">Web page</option>
                </select>
              </Field>
              <Field label="Short title">
                <input className="field" name="title" required minLength={2} maxLength={120} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="What was said">
                  <textarea className="field" name="quote" rows={2} required minLength={2} maxLength={1000} />
                </Field>
              </div>
              <Field label="Who said it">
                <input className="field" name="statedBy" maxLength={120} />
              </Field>
              <Field label="Date">
                <input className="field" type="date" name="statedOn" required defaultValue={today()} />
              </Field>
              {kind === "web" && (
                <div className="sm:col-span-2">
                  <Field label="Link">
                    <input className="field" type="url" name="url" required maxLength={500} />
                  </Field>
                </div>
              )}
              <div className="space-y-2 sm:col-span-2">
                <ErrorNote error={add.error} />
                <Button type="submit" variant="secondary" busy={add.isPending}>
                  Add source
                </Button>
              </div>
            </form>
          )}
        </Card>

        {!readOnly && (
          <Card title="Archive client">
            <p className="mb-3 text-sm text-muted">Hides the client from your list. Its data is kept.</p>
            <Button
              variant="danger"
              busy={archive.isPending}
              onClick={() => {
                if (window.confirm(`Archive ${client.name}?`)) archive.mutate();
              }}
            >
              Archive
            </Button>
          </Card>
        )}
      </div>
    </>
  );
}
