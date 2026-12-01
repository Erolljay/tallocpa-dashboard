"use client";

import { RiDeleteBinLine } from "@remixicon/react";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Textarea } from "@/components/base/textarea/textarea";

export type DeleteState = { error?: string };

/**
 * The Owner deletes something entered by mistake (a client, a return, a registration).
 * The dialog says what goes, can ask for a reason, and can ask the Owner to type a word
 * (the client's code) before the Delete button works. On success the action redirects.
 */
export function DeleteDialog({
  action,
  title,
  description,
  label = "Delete",
  askReason = false,
  confirmWord,
}: {
  action: (reason: string) => Promise<DeleteState>;
  title: string;
  description: string;
  label?: string;
  askReason?: boolean;
  /** Typed by the Owner to confirm, e.g. the client code. */
  confirmWord?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const formId = useId();
  const [state, run, pending] = useActionState(async (_: DeleteState, form: FormData) => action(String(form.get("reason") ?? "").trim()), {} as DeleteState);
  const ready = !confirmWord || typed.trim().toUpperCase() === confirmWord.toUpperCase();
  return (
    <>
      <Button variant="secondary" leadingIcon={RiDeleteBinLine} onClick={() => setOpen(true)}>{label}</Button>
      <Modal isOpen={open} onOpenChange={setOpen} size="sm">
        <ModalHeader title={title} description={description} />
        <ModalBody>
          <form id={formId} action={run} className="flex flex-col gap-3">
            {askReason && <Textarea name="reason" label="Reason" hint="Kept on file with the delete." isRequired rows={2} autoFocus />}
            {confirmWord && (
              <Input
                label={<>Type <bdi className="tabular-nums">{confirmWord}</bdi> to confirm</>}
                value={typed}
                onChange={setTyped}
                inputDir="ltr"
                autoFocus={!askReason}
              />
            )}
            {state.error && <p role="alert" className="text-caption-1-regular text-text-error-primary">{state.error}</p>}
          </form>
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" form={formId} variant="danger" disabled={pending || !ready}>{pending ? "Deleting…" : "Delete"}</Button>
        </ModalFooter>
      </Modal>
    </>
  );
}
