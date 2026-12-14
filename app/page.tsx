"use client";
import dynamic from "next/dynamic";
import { translate, navigation, descriptionsID } from "../ui/locale";
import { useState, useEffect, useCallback, useRef } from "react";
import { useForm } from "react-hook-form";
import {
  LayoutDashboard,
  Server,
  FolderOpen,
  Import,
  FlaskConical,
  Globe,
  Activity,
  Shuffle,
  Download,
  History,
  Settings,
  Search,
  Bell,
  Sun,
  Moon,
  Menu,
  Eye,
  EyeOff,
  LogOut,
  ChevronDown,
  ShieldCheck,
  X,
  Network,
} from "lucide-react";
import {
  PageHeading,
  Context,
  api,
  watch,
  Brand,
  ErrorBox,
  Modal,
  Status,
  go,
  paths,
  labels,
  message,
  type System,
  type Item,
} from "../ui/common";
import { RouteMap } from "../ui/route-map";
import { Overview } from "../ui/dashboard";
import { PasswordForm } from "../ui/password";
const loading = () => <p role="status">Loading…</p>;
const Inventory = dynamic(
  () => import("../ui/inventory").then((m) => m.Inventory),
  { loading },
);
const Editor = dynamic(() => import("../ui/inventory").then((m) => m.Editor), {
  loading,
});
const Detail = dynamic(() => import("../ui/inventory").then((m) => m.Detail), {
  loading,
});
const Groups = dynamic(() => import("../ui/inventory").then((m) => m.Groups), {
  loading,
});
const ImportView = dynamic(
  () => import("../ui/transfer").then((m) => m.ImportView),
  { loading },
);
const ExportView = dynamic(
  () => import("../ui/transfer").then((m) => m.ExportView),
  { loading },
);
const HistoryView = dynamic(
  () => import("../ui/operations").then((m) => m.HistoryView),
  { loading },
);
const Intelligence = dynamic(
  () => import("../ui/operations").then((m) => m.Intelligence),
  { loading },
);
const Logs = dynamic(() => import("../ui/operations").then((m) => m.Logs), {
  loading,
});
const Rotation = dynamic(
  () => import("../ui/settings").then((m) => m.Rotation),
  { loading },
);
const SettingsView = dynamic(
  () => import("../ui/settings").then((m) => m.SettingsView),
  { loading },
);
const icons = [
  LayoutDashboard,
  Server,
  FolderOpen,
  Import,
  FlaskConical,
  Globe,
  Activity,
  Shuffle,
  Download,
  History,
  Settings,
];
const descriptions = [
  "Health, performance and activity across your proxy fleet.",
  "Manage endpoints, credentials and monitoring.",
  "Organize endpoints and compare group health.",
  "Validate records before adding them to your inventory.",
  "Run HTTPS checks and compare connection timings.",
  "Inspect public addresses and track exit changes.",
  "Track availability, latency and background checks.",
  "Select eligible proxies without routing device traffic.",
  "Download or copy a filtered configuration.",
  "Review changes, checks and security events.",
  "Configure this installation and its monitoring worker.",
];
function Login({ done, error }: { done: () => void; error: string }) {
  const {
      register,
      handleSubmit,
      formState: { isSubmitting },
    } = useForm<{ name: string; password: string }>(),
    [err, set] = useState(""),
    [visible, reveal] = useState(false);
  return (
    <main className="login">
      <div className="loginbox">
        <div className="login-art">
          <Brand />
          <RouteMap />
          <small>
            <ShieldCheck size={17} /> Self-hosted workspace
          </small>
        </div>
        <div className="login-form">
          <h1>Sign in</h1>
          <p>Access your private proxy workspace.</p>
          <form
            onSubmit={handleSubmit(async (v) => {
              try {
                await api("login", v);
                done();
              } catch (e) {
                set(message(e));
              }
            })}
          >
            <label>
              Username
              <input autoComplete="username" required {...register("name")} />
            </label>
            <label htmlFor="login-password">Password</label>
            <span className="password-field">
              <input
                id="login-password"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                required
                {...register("password")}
              />{" "}
              <button
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
            <ErrorBox error={err || error} />
            <button className="primary" disabled={isSubmitting}>
              {isSubmitting ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
export default function Home() {
  const [sys, set] = useState<System | null>(),
    [err, fail] = useState(""),
    [version, bump] = useState(0),
    [screen, show] = useState(0),
    [mobile, drawer] = useState(false),
    [menu, popup] = useState(""),
    [theme, change] = useState(""),
    [toast, tell] = useState(""),
    [selected, select] = useState<string[]>([]),
    [search, setSearch] = useState(""),
    [editor, editState] = useState<{ p?: Item; copy?: boolean }>(),
    [detail, view] = useState(""),
    menuButton = useRef<HTMLButtonElement>(null),
    sidebar = useRef<HTMLElement>(null),
    input = useRef<HTMLInputElement>(null);
  const refresh = useCallback(() => bump((v) => v + 1), []);
  useEffect(() => {
    const nav = () => {
        show(Math.max(0, paths.indexOf(location.hash.slice(1))));
        drawer(false);
        popup("");
        view("");
        editState(undefined);
        window.scrollTo(0, 0);
      },
      keys = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "k") {
          e.preventDefault();
          input.current?.focus();
        }
        if (e.key === "Escape") {
          drawer(false);
          popup("");
        }
      },
      out = () => {
        set(null);
        fail("");
        tell("");
        drawer(false);
        select([]);
        setSearch("");
        editState(undefined);
        view("");
        popup("");
      };
    nav();
    change(localStorage.theme || "");
    window.addEventListener("hashchange", nav);
    window.addEventListener("keydown", keys);
    window.addEventListener("signedout", out);
    return () => {
      window.removeEventListener("hashchange", nav);
      window.removeEventListener("keydown", keys);
      window.removeEventListener("signedout", out);
    };
  }, []);
  useEffect(() => {
    if (!mobile) return;
    const button = menuButton.current;
    const desktop = matchMedia("(min-width: 981px)");
    const close = () => drawer(false);
    desktop.addEventListener("change", close);
    sidebar.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.focus();
    return () => {
      desktop.removeEventListener("change", close);
      button?.focus({ preventScroll: true });
    };
  }, [mobile]);
  const signedOut = sys === null;
  useEffect(() => {
    if (signedOut) return;
    let live = true;
    const stop = watch(async (signal) => {
      try {
        const v = await api<System>("system", {}, false, signal);
        if (live) {
          set((current) => (current === null ? null : v));
          fail("");
        }
      } catch (e) {
        if (live) {
          fail(message(e) === "Sign in required" ? "" : message(e));
        }
      }
    }, 8000);
    return () => {
      live = false;
      stop();
    };
  }, [version, signedOut]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => tell(""), 6500);
    return () => clearTimeout(t);
  }, [toast]);
  const mode = theme || sys?.settings.theme || "dark";
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.lang = sys?.settings.language || "en";
    document.title = sys?.settings.app || "My Proxy Manager";
  }, [mode, sys]);
  if (sys === undefined)
    return (
      <main className="login">
        <div>
          <Brand />
          <ErrorBox error={err} />
          {err && <button onClick={refresh}>Retry</button>}
        </div>
      </main>
    );
  if (!sys) return <Login done={() => set(undefined)} error={err} />;
  const lang = sys.settings.language,
    t = (x: string) => translate(lang, x),
    titles = lang === "id" ? navigation : labels;
  const heading = {
    title: titles[screen],
    description: (lang === "id" ? descriptionsID : descriptions)[screen],
  };
  const date = (v: unknown) =>
    v
      ? new Date(String(v)).toLocaleString(sys.settings.language, {
          timeZone: sys.settings.timezone,
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "—";
  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await fn();
      refresh();
      if (msg) tell(msg);
    } catch (e) {
      tell(message(e));
      if (document.querySelector("dialog[open]")) alert(message(e));
    }
  };
  const edit = (p?: Item, copy = false) => {
    popup("");
    view("");
    editState({ p, copy });
  };
  const toggle = (v: string) => popup(menu === v ? "" : v);
  return (
    <Context.Provider
      value={{
        t,
        sys,
        version,
        refresh,
        notify: tell,
        run,
        selected,
        select,
        edit,
        view,
        search,
        setSearch,
        date,
      }}
    >
      {mobile && (
        <button
          className="shade"
          aria-label="Close navigation"
          onClick={() => drawer(false)}
        />
      )}
      <aside id="sidebar" ref={sidebar} className={mobile ? "open" : ""}>
        <div className="side-brand">
          <Brand name={sys.settings.app} />
          <button
            className="close-nav"
            aria-label={t("Close navigation")}
            onClick={() => drawer(false)}
          >
            <X size={19} />
          </button>
        </div>
        <nav aria-label={t("Workspace")}>
          {titles.map((label, i) => {
            const Icon = icons[i];
            return (
              <div key={label}>
                {[0, 4, 8].includes(i) && (
                  <small>
                    {t(
                      i === 0
                        ? "Workspace"
                        : i === 4
                          ? "Network"
                          : "Administration",
                    )}
                  </small>
                )}
                <a
                  href={"#" + paths[i]}
                  aria-current={screen === i ? "page" : undefined}
                  onClick={() => drawer(false)}
                >
                  <Icon size={18} />
                  {label}
                </a>
              </div>
            );
          })}
        </nav>
        <div className="sidefoot">
          <Network size={19} />
          <div>
            <b>{t("Self-hosted")}</b>
            <small>{t(sys.online ? "Worker online" : "Worker offline")}</small>
          </div>
        </div>
      </aside>
      <div className="workspace" inert={mobile}>
        <div className="top">
          <button
            className="mobile"
            ref={menuButton}
            aria-expanded={mobile}
            aria-controls="sidebar"
            aria-label={t("Navigation")}
            onClick={() => drawer(true)}
          >
            <Menu size={19} />
          </button>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              go(1);
            }}
          >
            <Search size={18} />
            <input
              ref={input}
              type="search"
              aria-label="Global proxy search"
              placeholder={t("Search proxies")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <kbd>Ctrl K</kbd>
          </form>
          <button className="system" onClick={() => go(6)}>
            <Status v={sys.online ? "Worker online" : "Worker offline"} />
          </button>
          <button
            title={t("Switch theme")}
            aria-label={t("Switch theme")}
            onClick={() => {
              const v = mode === "dark" ? "light" : "dark";
              localStorage.theme = v;
              change(v);
            }}
          >
            {mode === "dark" ? <Sun /> : <Moon />}
          </button>
          <button
            aria-label={t("Notifications")}
            onClick={() => toggle("Notifications")}
          >
            <Bell />
            {!!sys.alerts.length && <i className="dot" />}
          </button>
          <button
            className="profile"
            aria-label={t("Account")}
            onClick={() => toggle("Account")}
          >
            <span>{sys.user[0].toUpperCase()}</span>
            <b>{sys.user}</b>
            <ChevronDown size={14} />
          </button>
        </div>
        <main className="content">
          {err && (
            <ErrorBox
              error={
                t("Refresh failed. Displayed data may be outdated.") + " " + err
              }
            />
          )}
          {screen !== 0 && <PageHeading {...heading} add={screen === 1} />}
          {
            [
              <Overview key="o" {...heading} />,
              <Inventory key="i" />,
              <Groups key="g" />,
              <ImportView key="b" />,
              <HistoryView key="t" />,
              <Intelligence key="ip" />,
              <HistoryView monitoring key="m" />,
              <Rotation key="r" />,
              <ExportView key="e" />,
              <Logs key="l" />,
              <SettingsView key="s" />,
            ][screen]
          }
        </main>
      </div>
      {menu && (
        <Modal title={menu} close={() => popup("")}>
          {menu === "Account" ? (
            <>
              <p>{sys.user} · Administrator</p>
              <div className="account-actions">
                <button
                  onClick={() => {
                    popup("");
                    go(10);
                  }}
                >
                  {t("Settings")}
                </button>{" "}
                <button onClick={() => popup("Change password")}>
                  {t("Change password")}
                </button>{" "}
                <button
                  onClick={() =>
                    run(async () => {
                      await api("logout");
                      window.dispatchEvent(new Event("signedout"));
                    })
                  }
                >
                  <LogOut size={16} />
                  {t("Sign out")}
                </button>
              </div>
            </>
          ) : menu === "Change password" ? (
            <PasswordForm />
          ) : sys.alerts.length ? (
            sys.alerts.map((a) => (
              <article key={a.id}>
                <div>
                  {a.event}
                  <p>{a.details}</p>
                  <small>{date(a.at)}</small>
                </div>
              </article>
            ))
          ) : (
            <p>{t("No recent alerts.")}</p>
          )}
        </Modal>
      )}
      {editor && <Editor {...editor} close={() => editState(undefined)} />}{" "}
      {detail && <Detail id={detail} close={() => view("")} />}
      {toast && (
        <button role="status" className="toast" onClick={() => tell("")}>
          {toast}
          <X size={16} />
        </button>
      )}
    </Context.Provider>
  );
}
