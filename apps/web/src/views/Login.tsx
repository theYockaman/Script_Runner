/**
 * Sign in (`#/login`), the kit's `LoginPage`. Says how to make the first admin when nobody can sign in yet, and
 * points the mobile apps at Settings for the API address.
 */

import { Alert, BrandLogo, Link } from "@theyockaman/ui";
import { LoginPage as KitLoginPage, type LoginValues } from "@theyockaman/ui/templates/auth";
import { useMemo, useState } from "react";
import { AuthClient } from "../api/users-api.js";
import { href } from "../shell/router.js";
import { useSession } from "../shell/session.js";
import { message, useLoad } from "../shell/useLoad.js";

/** The sign-in page. `apiProblem` is why the app couldn't check the session, if it couldn't. */
export function LoginPage({ apiProblem }: { apiProblem?: unknown }) {
  const { api, setUser } = useSession();
  const auth = useMemo(() => new AuthClient(api), [api]);
  const status = useLoad(() => auth.status().catch(() => null), [auth]);
  const [error, setError] = useState<string | null>(null);

  async function submit({ username, password }: LoginValues): Promise<void> {
    setError(null);
    try {
      setUser(await auth.login(username, password));
      location.hash = href("home");
    } catch (failure) {
      setError(message(failure));
    }
  }

  let notice;
  if (status.data === null || apiProblem) {
    notice = (
      <Alert variant="warning" title="The API didn't answer">
        {apiProblem ? `${message(apiProblem)}. ` : null}Check its address in <Link href={href("settings")}>Settings</Link>.
      </Alert>
    );
  } else if (status.data && !status.data.users) {
    notice = (
      <Alert variant="info" title="Nobody can sign in yet">
        On the server, make the first admin with <code>script_runner users create-admin &lt;username&gt;</code>.
      </Alert>
    );
  }

  return (
    <KitLoginPage
      variant="muted"
      brand={<BrandLogo variant="mark" showName height={32} />}
      title="Sign in"
      description="Use the account an admin made for you."
      identifier="username"
      remember={false}
      forgotHref={null}
      signupHref={null}
      autoFocus
      notice={notice}
      error={error}
      onSubmit={submit}
      footer={<>Using the mobile app? Set the API address in <Link href={href("settings")}>Settings</Link>.</>}
    />
  );
}
