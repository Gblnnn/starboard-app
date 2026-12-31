import { supabase } from "@/lib/supabase";

export interface PettyCashEmailNotice {
  empId: string;
  subject: string;
  message: string;
}

export async function sendPettyCashEmailNotices(
  notices: PettyCashEmailNotice[],
): Promise<number> {
  if (notices.length === 0) return 0;

  const { data, error } = await supabase.functions.invoke("send-email", {
    body: { notices },
  });
  if (error) throw new Error(error.message || "Failed to send email notifications.");
  const result = data as { failed?: number; error?: string } | null;
  if (result?.error) throw new Error(result.error);
  return result?.failed || 0;
}
