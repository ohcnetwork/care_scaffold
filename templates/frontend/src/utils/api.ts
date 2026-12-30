const STAFF_TOKEN_KEY = "care_access_token";
const PATIENT_TOKEN_KEY = "care_patient_token";
const BASE_PATH = "/api/__PLUGIN_SNAKE__";

/** The patient portal authenticates with an OTP token instead of a staff one. */
function getPatientToken(): string | null {
  try {
    const stored = JSON.parse(
      localStorage.getItem(PATIENT_TOKEN_KEY) || "null",
    );
    return typeof stored?.token === "string" ? stored.token : null;
  } catch {
    return null;
  }
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, data: unknown, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

function readErrorMessage(status: number, data: unknown) {
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    const detail = record.detail ?? record.non_field_errors;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && typeof detail[0] === "string") return detail[0];
  }
  return `Request failed with status ${status}`;
}

export async function request<T>(
  endpoint: string,
  method: Method = "GET",
  body?: unknown,
  queryParams?: Record<string, string | number | boolean | undefined | null>,
): Promise<T> {
  // CARE can use an empty same-origin base or an API mounted below a prefix.
  const url = new URL(window.CARE_API_URL, window.location.origin);
  url.pathname = url.pathname.replace(/\/+$/, "") + BASE_PATH + endpoint;

  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }

  // Match the credential to the endpoint even when both sessions are stored.
  const token = endpoint.startsWith("/otp/")
    ? getPatientToken()
    : localStorage.getItem(STAFF_TOKEN_KEY);

  const response = await fetch(url, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // Parse text-then-JSON so empty 204 bodies don't throw.
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // Preserve the status of non-JSON errors, e.g. an HTML 502 proxy page.
      throw new ApiError(response.status, null, "Expected a JSON response");
    }
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data,
      readErrorMessage(response.status, data),
    );
  }

  return data as T;
}

export const API = {
  async config() {
    const data = await request<{ enabled: boolean }>("/config/");
    if (typeof data?.enabled !== "boolean") {
      throw new Error("Invalid plugin config response");
    }
    return data;
  },
};
