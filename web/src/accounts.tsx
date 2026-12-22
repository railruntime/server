import { useEffect, useState } from "react";
import { request } from "./request";
import { Button, RefreshButton } from "./ui";

export type Identity = {
  username: string;
  role: "admin" | "operator" | "viewer";
};
type Account = Identity & { disabled: boolean };

export function Accounts() {
  const [list, setList] = useState<Account[]>();
  const [edit, setEdit] = useState<Account | "new">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function load() {
    setError("");
    try {
      setList(await request<Account[]>("accounts"));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const current = edit === "new" ? undefined : edit;
  function open(next?: Account | "new") {
    setError("");
    setMessage("");
    setEdit(next);
  }
  async function save(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const saved = await request<Account>(
        "accounts",
        {
          username: current?.username ?? form.get("username"),
          role: form.get("role"),
          disabled: form.has("disabled"),
          password: form.get("password"),
        },
        current ? "PUT" : "POST",
      );
      setEdit(undefined);
      setMessage(
        current
          ? `Saved ${saved.username} and signed out their sessions.`
          : `Created ${saved.username}.`,
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Local accounts</h2>
        {!edit && (
          <Button disabled={!list} onClick={() => open("new")}>
            Add account
          </Button>
        )}
      </div>
      <p className="meta">
        Operators manage the roster, layout, freight and simulation. Viewers can
        inspect Overview and movement history. Only admin can change railroad
        defaults and accounts.
      </p>
      {edit ? (
        <form className="stack" onSubmit={save}>
          <h3>{current ? `Edit ${current.username}` : "New account"}</h3>
          {!current && (
            <label>
              Username
              <input
                name="username"
                required
                autoComplete="off"
                pattern={"[A-Za-z][A-Za-z0-9_\\-]{2,31}"}
                maxLength={32}
              />
              <span className="meta">
                Start with a letter. Use 3–32 letters, digits, underscores or
                hyphens.
              </span>
            </label>
          )}
          <label>
            Role
            <select name="role" defaultValue={current?.role ?? "viewer"}>
              <option value="viewer">Viewer</option>
              <option value="operator">Operator</option>
            </select>
          </label>
          <label>
            {current ? "New password" : "Password"}
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required={!current}
              minLength={16}
              maxLength={512}
            />
            <span className="meta">
              Use at least 16 characters.
              {current ? " Leave blank to keep the existing password." : ""}
            </span>
          </label>
          {current && (
            <>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="disabled"
                  defaultChecked={current.disabled}
                />
                Disable account
              </label>
              <p className="meta">
                Saving signs this user out on every device.
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy} type="submit">
              {current ? "Save account" : "Create account"}
            </Button>
            <Button disabled={busy} onClick={() => open()}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        list?.map((a) => (
          <div
            key={a.username}
            className="flex items-center justify-between gap-3 border-b border-slate-200 py-3"
          >
            <div className="min-w-0 wrap-anywhere">
              <strong>{a.username}</strong>
              <div className="meta capitalize">
                {a.role}
                {a.disabled ? " · Disabled" : ""}
              </div>
            </div>
            <Button aria-label={`Edit ${a.username}`} onClick={() => open(a)}>
              Edit
            </Button>
          </div>
        ))
      )}
      {error && (
        <p role="alert">
          {error} {!edit && <RefreshButton onClick={() => void load()} />}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
