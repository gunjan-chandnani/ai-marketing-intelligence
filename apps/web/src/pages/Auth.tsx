import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, NotebookPen, Sparkles, Target } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button, ErrorNote, Field } from "../components/ui";
import { api } from "../lib/api";

const LOOP = [
  { icon: BadgeCheck, title: "Evidence", text: "Numbers calculated from your own campaign data." },
  { icon: Sparkles, title: "Recommendation", text: "Clearly marked as measured, sourced or hypothesis." },
  { icon: NotebookPen, title: "Decision", text: "Record the target and when you'll check it." },
  { icon: Target, title: "Outcome", text: "See what actually changed." },
];

export function Auth() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const submit = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: Record<string, unknown> }) => api.post(path, body),
    onSuccess: async () => {
      navigate("/");
      // Drops anything cached for a previous user and asks the server who is signed in now.
      await queryClient.resetQueries();
    },
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit.mutate({ path: `/auth/${mode}`, body: Object.fromEntries(new FormData(event.currentTarget)) });
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="hidden flex-col justify-center border-r border-line bg-surface px-12 xl:px-20 lg:flex">
        <h2 className="max-w-md text-3xl font-semibold tracking-tight">Marketing decisions you can explain to a client.</h2>
        <ol className="mt-10 space-y-6">
          {LOOP.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                <Icon className="size-5" aria-hidden />
              </span>
              <span>
                <span className="block font-medium">{title}</span>
                <span className="text-sm text-muted">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <main className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight">{mode === "login" ? "Sign in" : "Create your agency account"}</h1>
          <p className="mt-1 mb-6 text-sm text-muted">AI Marketing Intelligence Platform</p>
          <form onSubmit={onSubmit} className="space-y-4" key={mode}>
            {mode === "register" && (
              <>
                <Field label="Your name">
                  <input className="field" name="name" required minLength={2} autoComplete="name" />
                </Field>
                <Field label="Agency name">
                  <input className="field" name="organizationName" required minLength={2} autoComplete="organization" />
                </Field>
              </>
            )}
            <Field label="Email">
              <input className="field" type="email" name="email" required autoComplete="email" />
            </Field>
            <Field label="Password" hint={mode === "register" ? "At least 10 characters" : undefined}>
              <input
                className="field"
                type="password"
                name="password"
                required
                minLength={mode === "register" ? 10 : 1}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
              />
            </Field>
            <ErrorNote error={submit.error} />
            <Button type="submit" className="w-full" busy={submit.isPending}>
              {mode === "login" ? "Sign in" : "Create account"}
            </Button>
          </form>
          <Button
            variant="secondary"
            className="mt-3 w-full"
            disabled={submit.isPending}
            onClick={() => submit.mutate({ path: "/auth/demo" })}
          >
            Explore the demo without an account
          </Button>
          <p className="mt-6 text-center text-sm text-muted">
            {mode === "login" ? "New here?" : "Already have an account?"}{" "}
            <button
              type="button"
              className="cursor-pointer font-medium text-accent underline"
              onClick={() => {
                submit.reset();
                setMode(mode === "login" ? "register" : "login");
              }}
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
