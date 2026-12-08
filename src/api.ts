export interface Invitation {
  id: number;
  plan: string;
  monthly_fee: string;
  due_day: number;
  expires_at: string;
  url: string;
}

export interface PublicInvitation {
  plan: string;
  monthly_fee: string;
  due_day: number;
  expires_at: string;
}

export interface Registration {
  id: number;
  name: string;
  email: string;
  whatsapp: string;
  status: "review" | "reviewed" | "done";
  plan: string;
  monthly_fee: string;
  due_day: number;
  created_at: string;
  updated_at: string;
}

export interface ContractSnapshot {
  professional_name: string;
  student_name: string;
  student_email: string;
  student_whatsapp: string;
  plan: string;
  monthly_fee: string;
  due_day: number;
  issued_at: string;
}

export interface ContractDocument {
  id: number;
  registration_id: number;
  snapshot: ContractSnapshot;
  created_at: string;
  download_url: string;
}

export interface RegistrationInput {
  name: string;
  email: string;
  whatsapp: string;
}

export interface MonthlyFee {
  id: number;
  registration_id: number;
  student_name: string;
  reference_month: string;
  amount: string;
  due_date: string;
  paid_at: string | null;
  status: "open" | "overdue" | "paid";
  created_at: string;
}

export interface ScheduledLesson {
  id: number;
  student_id: number;
  student_name: string;
  lesson_date: string;
  start_time: string;
  attendance_status:
    | "scheduled"
    | "present"
    | "absent"
    | "notice"
    | "cancelled_by_owner"
    | "legacy_absence";
  attendance_notice?: string | null;
}

export type AttendanceResult = Exclude<ScheduledLesson["attendance_status"], "scheduled">;

export interface MakeupAppointment {
  id: number;
  status: "scheduled" | "completed" | "cancelled" | "missed";
  lesson: ScheduledLesson;
  created_at: string;
}

export interface MakeupCase {
  id: number;
  status: "pending" | "scheduled" | "completed" | "cancelled";
  original: ScheduledLesson;
  replacement: MakeupAppointment | null;
  appointments: MakeupAppointment[];
  eligibility_notice?: string | null;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function getCsrfCookie(): string | null {
  const cookie = document.cookie
    .split("; ")
    .find((part) => part.startsWith("csrftoken="));
  return cookie ? decodeURIComponent(cookie.slice("csrftoken=".length)) : null;
}

export async function initializeCsrf(): Promise<void> {
  const response = await fetch("/api/csrf/", { credentials: "same-origin" });
  if (!response.ok) {
    throw new ApiError(response.status, "Não foi possível iniciar a sessão segura.");
  }
}

async function readError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  if (typeof body === "object" && body !== null && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string") {
      const code = "code" in body && typeof body.code === "string" ? body.code : undefined;
      return new ApiError(response.status, detail, code);
    }
  }
  if (typeof body === "object" && body !== null) {
    const messages = Object.entries(body)
      .map(([field, value]) => {
        const detail = Array.isArray(value) ? value.join(" ") : String(value);
        return `${field}: ${detail}`;
      })
      .join(" ");
    if (messages) return new ApiError(response.status, messages);
  }
  return new ApiError(response.status, `A solicitação falhou (${response.status}).`);
}

export async function updateLessonAttendance(
  lessonId: number,
  attendanceStatus: AttendanceResult,
): Promise<ScheduledLesson | null> {
  const submit = (confirmCancelReplacement: boolean) => apiRequest<ScheduledLesson>(
    `/api/lessons/${lessonId}/attendance/`,
    {
      method: "PATCH",
      body: JSON.stringify({
        attendance_status: attendanceStatus,
        confirm_cancel_replacement: confirmCancelReplacement,
      }),
    },
  );

  try {
    return await submit(false);
  } catch (error) {
    if (
      !(error instanceof ApiError)
      || error.code !== "active_replacement_confirmation_required"
    ) {
      throw error;
    }
    if (!window.confirm(error.message)) return null;
    return submit(true);
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (options.method && options.method !== "GET") {
    const csrfToken = getCsrfCookie();
    if (csrfToken) headers.set("X-CSRFToken", csrfToken);
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  if (!response.ok) throw await readError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function login(username: string, password: string): Promise<void> {
  await initializeCsrf();
  const csrfToken = getCsrfCookie();
  if (!csrfToken) {
    throw new ApiError(403, "Cookie CSRF não recebido do servidor.");
  }

  const body = new URLSearchParams({
    username,
    password,
    csrfmiddlewaretoken: csrfToken,
    next: "/api/registrations/",
  });
  const response = await fetch("/accounts/login/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-CSRFToken": csrfToken,
    },
    body,
    credentials: "same-origin",
  });
  if (!response.ok) {
    throw new ApiError(response.status, "Não foi possível entrar.");
  }

  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new ApiError(400, "Usuário ou senha inválidos.");
  }
}

export async function logout(): Promise<void> {
  await initializeCsrf();
  const csrfToken = getCsrfCookie();
  if (!csrfToken) throw new ApiError(403, "Cookie CSRF não recebido do servidor.");

  const response = await fetch("/accounts/logout/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-CSRFToken": csrfToken,
    },
    body: new URLSearchParams({ csrfmiddlewaretoken: csrfToken }),
    credentials: "same-origin",
  });
  if (!response.ok) throw new ApiError(response.status, "Não foi possível sair.");
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 410) {
      return "Este convite expirou ou já foi utilizado. Solicite um novo link à personal.";
    }
    if (error.status === 404) {
      return "Convite ou cadastro não encontrado.";
    }
    if (error.status === 403) {
      return "Sua sessão expirou ou a ação precisa de proteção CSRF. Entre novamente.";
    }
    return error.message;
  }
  return error instanceof Error ? error.message : "Ocorreu um erro inesperado.";
}
