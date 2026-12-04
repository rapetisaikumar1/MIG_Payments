import { permanentRedirect } from "next/navigation";

/** The page moved to /accounts; keep old links and bookmarks working. */
export default function PaymentMethodsRedirect() {
  permanentRedirect("/accounts");
}
