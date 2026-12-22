import { Alert, AlertDescription } from "@/components/ui/alert"

/** What went wrong, where it did; nothing without a text. */
export function ErrorLine({ text }: { readonly text: string | undefined }) {
  return text ? (
    <Alert variant="destructive">
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  ) : null
}
