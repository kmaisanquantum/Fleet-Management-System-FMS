import { Link, useLocation } from "react-router-dom";
import { visibleNavGroups } from "../navigation";

interface Crumb {
  label: string;
  to?: string;
}

function buildCrumbs(pathname: string, role?: string | null): Crumb[] {
  const home = role === "client_user" ? "/telemetry" : "/fleet";
  const items = visibleNavGroups(role).flatMap((group) =>
    group.items.map((item) => ({ ...item, group: group.title }))
  );
  const match = items
    .filter((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];

  if (!match) return [];

  const crumbs: Crumb[] = [
    { label: "Home", to: home },
    { label: match.group },
    { label: match.label, to: pathname === match.to ? undefined : match.to },
  ];
  const rest = pathname
    .slice(match.to.length)
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);

  if (rest.length === 0) return crumbs;

  if (match.to === "/telemetry" && rest[0] === "device" && rest[1]) {
    const devicePath = `/telemetry/device/${encodeURIComponent(rest[1])}`;
    crumbs.push({
      label: `Device ${rest[1]}`,
      to: rest[2] === "configurator" ? devicePath : undefined,
    });
    if (rest[2] === "configurator") crumbs.push({ label: "Configurator" });
  } else if (match.to === "/vehicles") {
    crumbs.push({ label: "Vehicle details" });
  } else if (match.to === "/drivers") {
    crumbs.push({ label: "Driver details" });
  } else if (match.to === "/device-configurator" && rest[0]) {
    crumbs.push({ label: rest[0] });
  } else {
    crumbs.push({ label: rest.join(" / ") });
  }

  return crumbs;
}

export default function Breadcrumbs({ role }: { role?: string | null }) {
  const { pathname } = useLocation();
  const crumbs = buildCrumbs(pathname, role);
  if (crumbs.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="hidden md:flex min-w-0 items-center">
      <ol className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11px] text-ink-500">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
              {index > 0 && (
                <span aria-hidden="true" className="text-base-600">
                  /
                </span>
              )}
              {crumb.to && !last ? (
                <Link to={crumb.to} className="truncate transition-colors hover:text-ink-200">
                  {crumb.label}
                </Link>
              ) : (
                <span
                  className={`truncate ${last ? "text-ink-200" : ""}`}
                  aria-current={last ? "page" : undefined}
                >
                  {crumb.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
