"use client";

import { useEffect, useRef, useState } from "react";

import type {
  DocumentCheckStatus,
  DocumentPhotoVerification,
} from "@/lib/documentCheck";

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT_FILES =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf";
const ACCEPT_CAMERA = "image/*";

function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPod|Android.+Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }
  if (/iPad|Android/i.test(ua) && navigator.maxTouchPoints > 0) {
    return true;
  }
  if (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua)) {
    return true;
  }
  return window.matchMedia("(hover: none) and (pointer: coarse)").matches;
}

function extensionFromFile(file: File): string | null {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  if (name.endsWith(".png") || type === "image/png") return "png";
  if (name.endsWith(".webp") || type === "image/webp") return "webp";
  if (name.endsWith(".heic") || type === "image/heic" || type === "image/heif") {
    return "heic";
  }
  if (name.endsWith(".pdf") || type === "application/pdf") return "pdf";
  if (
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    type === "image/jpeg" ||
    type.startsWith("image/")
  ) {
    return "jpg";
  }
  return null;
}

async function presignAndUpload(
  file: File,
  extension: string,
  access: { accessToken: string; phoneCipher?: string }
): Promise<string> {
  const contentType = file.type || (extension === "pdf" ? "application/pdf" : "image/jpeg");
  const presignResponse = await fetch("/api/document-presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      accessToken: access.accessToken,
      phoneCipher: access.phoneCipher,
      extension,
      contentType,
      size: file.size,
    }),
  });

  const presign = (await presignResponse.json()) as {
    uploadUrl?: string;
    publicUrl?: string;
    headers?: Record<string, string>;
    error?: string;
  };

  if (!presignResponse.ok || !presign.uploadUrl || !presign.publicUrl) {
    throw new Error(presign.error ?? "Falha ao preparar o envio.");
  }

  const uploadResponse = await fetch(presign.uploadUrl, {
    method: "PUT",
    headers: presign.headers ?? { "Content-Type": contentType },
    body: file,
  });

  if (!uploadResponse.ok) {
    throw new Error("Falha ao enviar a foto. Tente novamente.");
  }

  return presign.publicUrl;
}

export function DocumentPhotoField({
  accessToken,
  phoneCipher,
  disabled = false,
  required = false,
  onBusyChange,
  checkDocument,
}: {
  accessToken: string;
  phoneCipher?: string;
  disabled?: boolean;
  required?: boolean;
  onBusyChange?: (busy: boolean) => void;
  checkDocument?: (url: string) => Promise<DocumentPhotoVerification>;
}) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const uploadSeq = useRef(0);
  const [isMobile, setIsMobile] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [publicUrl, setPublicUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [isPdf, setIsPdf] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [checkStatus, setCheckStatus] = useState<
    DocumentCheckStatus | "checking" | ""
  >("");
  const [proof, setProof] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setIsMobile(isMobileDevice());
  }, []);

  const validityMessage = !required
    ? ""
    : uploading
      ? "Aguarde a conferência do documento."
      : !publicUrl
        ? "Envie a foto do documento com foto."
        : checkDocument && !proof
          ? "Envie um arquivo ou uma foto mais legível do documento."
          : "";

  useEffect(() => {
    urlInputRef.current?.setCustomValidity(validityMessage);
  }, [validityMessage]);

  useEffect(() => {
    return () => {
      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handleFile(file: File | undefined) {
    if (!file || disabled) return;

    setError("");
    const extension = extensionFromFile(file);
    if (!extension) {
      setError("Use uma foto ou um PDF do documento.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Arquivo muito grande. Use no máximo 10 MB.");
      return;
    }

    if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    const localPreview = URL.createObjectURL(file);
    const seq = ++uploadSeq.current;
    setPreviewUrl(localPreview);
    setFileName(file.name);
    setIsPdf(extension === "pdf");
    setPublicUrl("");
    setCheckStatus("");
    setProof("");
    setUploading(true);
    onBusyChange?.(true);

    try {
      const uploaded = await presignAndUpload(file, extension, {
        accessToken,
        phoneCipher,
      });
      if (seq !== uploadSeq.current) return;
      setPublicUrl(uploaded);

      if (checkDocument) {
        setCheckStatus("checking");
        const verification = await checkDocument(uploaded).catch(
          (): DocumentPhotoVerification => ({ status: "nao_verificado", proof: "" })
        );
        if (seq === uploadSeq.current) {
          setCheckStatus(verification.status);
          setProof(verification.proof);
        }
      }
    } catch (uploadError) {
      if (seq !== uploadSeq.current) return;
      setPublicUrl("");
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Não foi possível enviar a foto."
      );
    } finally {
      if (seq === uploadSeq.current) {
        setUploading(false);
        onBusyChange?.(false);
      }
      if (cameraInputRef.current) cameraInputRef.current.value = "";
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function clearPhoto() {
    uploadSeq.current += 1;
    if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
    setPublicUrl("");
    setFileName("");
    setIsPdf(false);
    setCheckStatus("");
    setProof("");
    setError("");
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  const busy = disabled || uploading;

  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-stone-700">
        Documento com foto
        {required ? null : (
          <>
            {" "}
            <span className="font-medium text-stone-500">(opcional)</span>
          </>
        )}
      </p>
      <p className="mb-3 text-sm leading-relaxed text-stone-500">
        RG, CNH ou outro documento com foto.
        {isMobile
          ? " Tire a foto agora ou escolha um arquivo."
          : " Envie uma foto ou um PDF."}
      </p>

      <input
        ref={cameraInputRef}
        type="file"
        accept={ACCEPT_CAMERA}
        capture="environment"
        disabled={busy}
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT_FILES}
        disabled={busy}
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      <input
        ref={urlInputRef}
        type="text"
        name="documentPhotoUrl"
        value={publicUrl}
        required={required && !disabled}
        inputMode="none"
        onChange={() => undefined}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />
      <input type="hidden" name="documentCheckProof" value={proof} />

      {previewUrl ? (
        <div
          className="relative overflow-hidden rounded-2xl border border-stone-300 bg-white"
          aria-busy={uploading}
        >
          {uploading ? (
            <div
              role="status"
              className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/85 backdrop-blur-[1px]"
            >
              <span
                aria-hidden="true"
                className="h-9 w-9 animate-spin rounded-full border-4 border-stone-200 border-t-brand-dark"
              />
              <span className="text-sm font-semibold text-stone-700">
                {checkStatus === "checking"
                  ? "Conferindo o documento..."
                  : "Enviando foto..."}
              </span>
            </div>
          ) : null}
          {isPdf ? (
            <div className="px-4 py-8 text-center text-sm font-medium text-stone-600">
              PDF selecionado
              {fileName ? `: ${fileName}` : ""}
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt="Documento com foto"
              className="max-h-56 w-full bg-stone-50 object-contain"
            />
          )}
          <div className={`border-t border-stone-200 p-3 ${isMobile ? "grid grid-cols-2 gap-2" : "flex gap-2"}`}>
            {isMobile ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => cameraInputRef.current?.click()}
                  className="rounded-xl bg-stone-100 px-3 py-2.5 text-sm font-semibold text-stone-800"
                >
                  Tirar foto
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-xl bg-stone-100 px-3 py-2.5 text-sm font-semibold text-stone-800"
                >
                  Arquivos
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 rounded-xl bg-stone-100 px-3 py-2.5 text-sm font-semibold text-stone-800"
              >
                Trocar
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={clearPhoto}
              className={`rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-700 ${isMobile ? "col-span-2" : "flex-1"}`}
            >
              Remover
            </button>
          </div>
        </div>
      ) : isMobile ? (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => cameraInputRef.current?.click()}
            className="flex h-28 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-stone-300 bg-white px-3 text-center"
          >
            <span className="text-sm font-semibold text-brand-dark">Tirar foto</span>
            <span className="text-xs text-stone-500">Câmera</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-28 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-stone-300 bg-white px-3 text-center"
          >
            <span className="text-sm font-semibold text-brand-dark">Arquivos</span>
            <span className="text-xs text-stone-500">Galeria ou PDF</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-stone-300 bg-white px-4 text-center"
        >
          <span className="text-sm font-semibold text-brand-dark">
            Enviar foto do documento
          </span>
          <span className="text-xs text-stone-500">JPG, PNG ou PDF · até 10 MB</span>
        </button>
      )}

      {checkStatus === "verificado" ? (
        <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          Documento reconhecido.
        </p>
      ) : null}
      {checkStatus === "reprovado" ? (
        <p
          role="alert"
          className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium leading-relaxed text-rose-800"
        >
          Não conseguimos ler bem o documento neste envio. Envie um arquivo ou
          uma foto mais legível, com o documento inteiro, nítido e sem nada
          por cima (janelas, dedos ou reflexo).
        </p>
      ) : null}
      {checkStatus === "nao_verificado" ? (
        <p
          role="alert"
          className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium leading-relaxed text-rose-800"
        >
          Não conseguimos conferir o documento agora. Envie a foto novamente.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
