import { useAuth } from "@/components/AuthProvider";
import Back from "@/components/back";
import { supabase } from "@/lib/supabase";
import { motion } from "framer-motion";
import { AlertCircle, Check, CheckCircle2, Loader2, Mail, Save, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import AccessDenied from "./petty-cash-management/AccessDenied";

const CONFIG_ID = "starboard";

const INPUT_STYLE: React.CSSProperties = {
  width: "100%",
  padding: "0.75rem",
  borderRadius: "0.65rem",
  border: "1px solid rgba(100,100,100,0.2)",
  fontSize: "0.875rem",
  fontFamily: "inherit",
  boxSizing: "border-box",
  backgroundColor: "#fff",
  color: "#111",
};

const LABEL_STYLE: React.CSSProperties = {
  display: "block",
  fontSize: "0.75rem",
  fontWeight: 600,
  marginBottom: "0.3rem",
  opacity: 0.7,
};

interface EmailConfiguration {
  sender_email: string;
  sender_name: string;
  smtp_host: string;
  smtp_port: number;
  smtp_secure: boolean;
  active: boolean;
}

const EMPTY_CONFIGURATION: EmailConfiguration = {
  sender_email: "",
  sender_name: "",
  smtp_host: "smtp.gmail.com",
  smtp_port: 587,
  smtp_secure: false,
  active: true,
};

export default function EmailConfiguration({ embedMode = false }: { embedMode?: boolean }) {
  const { userData } = useAuth();
  const isAdmin = userData?.role === "admin";
  const [configuration, setConfiguration] = useState<EmailConfiguration>(EMPTY_CONFIGURATION);
  const [smtpPassword, setSmtpPassword] = useState("");
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testRecipient, setTestRecipient] = useState("");
  const [testSubject, setTestSubject] = useState("Starboard email configuration test");
  const [testMessage, setTestMessage] = useState(
    "This is a test email sent from the Starboard email configuration page.",
  );
  const [testing, setTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<
    { state: "idle" | "success" | "error"; message: string }
  >({ state: "idle", message: "Not tested" });

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    const loadConfiguration = async () => {
      try {
        const { data, error } = await supabase
          .from("email_configuration")
          .select(
            "sender_email, sender_name, smtp_host, smtp_port, smtp_secure, smtp_password_secret_id, active",
          )
          .eq("id", CONFIG_ID)
          .maybeSingle();

        if (error) throw error;
        if (isMounted && data) {
          setConfiguration({
            sender_email: data.sender_email || "",
            sender_name: data.sender_name || "",
            smtp_host: data.smtp_host || "smtp.gmail.com",
            smtp_port: Number(data.smtp_port) || 587,
            smtp_secure: data.smtp_secure === true,
            active: data.active !== false,
          });
          setPasswordConfigured(Boolean(data.smtp_password_secret_id));
        }
      } catch (error: unknown) {
        const message =
          typeof error === "object" &&
          error !== null &&
          "message" in error &&
          typeof error.message === "string"
            ? error.message
            : "Failed to load email configuration";
        toast.error(message);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void loadConfiguration();
    return () => {
      isMounted = false;
    };
  }, [isAdmin]);

  const updateField = (field: keyof EmailConfiguration, value: string | number | boolean) => {
    setConfiguration((current) => ({ ...current, [field]: value }));
  };

  const validateConfiguration = () => {
    const requiredFields: Array<[keyof EmailConfiguration, string]> = [
      ["sender_email", "Gmail sender address"],
      ["sender_name", "Sender name"],
      ["smtp_host", "SMTP host"],
    ];

    for (const [field, label] of requiredFields) {
      if (!String(configuration[field]).trim()) {
        toast.error(`${label} is required`);
        return false;
      }
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuration.sender_email.trim())) {
      toast.error("Enter a valid Gmail sender address");
      return false;
    }

    if (!Number.isInteger(configuration.smtp_port) || configuration.smtp_port <= 0) {
      toast.error("Enter a valid SMTP port");
      return false;
    }

    if (!passwordConfigured && !smtpPassword.trim()) {
      toast.error("Gmail app password is required");
      return false;
    }

    return true;
  };

  const saveConfiguration = async () => {
    if (!validateConfiguration()) return;

    setSaving(true);
    try {
      const { error } = await supabase.rpc("save_email_configuration", {
        p_id: CONFIG_ID,
        p_sender_email: configuration.sender_email.trim(),
        p_sender_name: configuration.sender_name.trim(),
        p_smtp_host: configuration.smtp_host.trim(),
        p_smtp_port: configuration.smtp_port,
        p_smtp_password: smtpPassword.trim() || null,
        p_smtp_secure: configuration.smtp_secure,
        p_active: configuration.active,
      });

      if (error) throw error;
      setSmtpPassword("");
      setPasswordConfigured(true);
      setTestStatus({ state: "idle", message: "Configuration saved - test email not run" });
      toast.success("Email configuration saved");
    } catch (error: unknown) {
      const message =
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof error.message === "string"
          ? error.message
          : "Failed to save email configuration";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const sendTestEmail = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testRecipient.trim())) {
      toast.error("Enter a valid test recipient email address");
      return;
    }

    setTesting(true);
    setTestStatus({ state: "idle", message: "Sending test email..." });
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) throw new Error("Sign in again before testing email.");

      const response = await fetch("/.netlify/functions/send-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({
          testEmail: {
            recipient: testRecipient.trim(),
            subject: testSubject.trim(),
            message: testMessage.trim(),
          },
        }),
      });
      const responseText = await response.text();
      let result: { sent?: number; error?: string } = {};
      try {
        result = JSON.parse(responseText) as { sent?: number; error?: string };
      } catch {
        throw new Error(
          `Email function returned HTTP ${response.status} (${response.statusText || "request failed"}) instead of JSON. Confirm the send-email Netlify function is deployed.`,
        );
      }
      if (!response.ok) throw new Error(result.error || "Test email could not be sent.");
      if (!result.sent) throw new Error("The test email was not sent.");

      setTestStatus({ state: "success", message: `Test email sent successfully to ${testRecipient.trim()}` });
      toast.success("Test email sent");
    } catch (error: unknown) {
      const message =
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof error.message === "string"
          ? error.message
          : "Test email failed";
      setTestStatus({ state: "error", message });
      toast.error(message);
    } finally {
      setTesting(false);
    }
  };

  if (!isAdmin) {
    return (
      <AccessDenied
        title="Email Configuration Restricted"
        message="Only administrators can configure the email sender."
      />
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      style={{ minHeight: "100svh", paddingBottom: "2rem" }}
    >
      {!embedMode && (
        <Back
          fixed
          blurBG
          title="Email Configuration"
          icon={<Mail width="1.125rem" />}
        />
      )}

      <div
        className="pc-page-content"
        style={{
          padding: embedMode ? "0" : "5rem 1rem 2rem",
          maxWidth: 560,
          margin: "0 auto",
        }}
      >
        <div
          style={{
            padding: "1.25rem",
            borderRadius: "1rem",
            border: "1px solid rgba(100,100,100,0.12)",
            background: "var(--card, rgba(255,255,255,0.04))",
            marginBottom: "1rem",
          }}
        >
          <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "0.4rem" }}>
            Gmail sender setup
          </h2>
          <p style={{ fontSize: "0.78rem", opacity: 0.72, lineHeight: 1.55 }}>
            Enter the Gmail account and app password used for sending emails.
            The app password is encrypted in Supabase Vault and is never shown
            again after it is saved.
          </p>
        </div>

        {loading ? (
          <div style={{ textAlign: "center", padding: "3rem" }}>
            <Loader2 className="animate-spin" />
          </div>
        ) : (
          <div
            style={{
              padding: "1.25rem",
              borderRadius: "1rem",
              border: "1px solid rgba(100,100,100,0.12)",
              background: "var(--card, rgba(255,255,255,0.04))",
            }}
          >
            <div style={{ marginBottom: "1rem" }}>
              <label htmlFor="sender-email" style={LABEL_STYLE}>Gmail sender address *</label>
              <input
                id="sender-email"
                type="email"
                required
                value={configuration.sender_email}
                onChange={(event) => updateField("sender_email", event.target.value)}
                placeholder="notifications@soharstar.com"
                style={INPUT_STYLE}
              />
            </div>

            <div style={{ marginBottom: "1rem" }}>
              <label htmlFor="sender-name" style={LABEL_STYLE}>Sender name *</label>
              <input
                id="sender-name"
                type="text"
                required
                value={configuration.sender_name}
                onChange={(event) => updateField("sender_name", event.target.value)}
                placeholder="Starboard"
                style={INPUT_STYLE}
              />
            </div>

            <div style={{ marginBottom: "1rem" }}>
              <label htmlFor="smtp-host" style={LABEL_STYLE}>SMTP host *</label>
              <input
                id="smtp-host"
                type="text"
                required
                value={configuration.smtp_host}
                onChange={(event) => updateField("smtp_host", event.target.value)}
                placeholder="smtp.gmail.com"
                style={INPUT_STYLE}
              />
            </div>

            <div style={{ marginBottom: "1rem" }}>
              <label htmlFor="smtp-port" style={LABEL_STYLE}>SMTP port *</label>
              <input
                id="smtp-port"
                type="number"
                min={1}
                max={65535}
                required
                value={configuration.smtp_port}
                onChange={(event) => updateField("smtp_port", Number(event.target.value))}
                placeholder="587"
                style={INPUT_STYLE}
              />
            </div>

            <div style={{ marginBottom: "1rem" }}>
              <label htmlFor="smtp-password" style={LABEL_STYLE}>
                Gmail app password {passwordConfigured ? "" : "*"}
              </label>
              <input
                id="smtp-password"
                type="password"
                required={!passwordConfigured}
                value={smtpPassword}
                onChange={(event) => setSmtpPassword(event.target.value)}
                placeholder={passwordConfigured ? "Leave blank to keep existing password" : "16-character Gmail app password"}
                style={INPUT_STYLE}
              />
              <p style={{ marginTop: "0.35rem", fontSize: "0.72rem", opacity: 0.65 }}>
                Use a Gmail app password, not your normal Google account password.
              </p>
            </div>

            <label
              htmlFor="smtp-secure"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.55rem",
                marginBottom: "1rem",
                cursor: "pointer",
                fontSize: "0.82rem",
                fontWeight: 600,
              }}
            >
              <input
                id="smtp-secure"
                type="checkbox"
                checked={configuration.smtp_secure}
                onChange={(event) => updateField("smtp_secure", event.target.checked)}
              />
              Use implicit SSL/TLS (usually port 465)
            </label>

            <label
              htmlFor="email-active"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.55rem",
                marginBottom: "1.25rem",
                cursor: "pointer",
                fontSize: "0.82rem",
                fontWeight: 600,
              }}
            >
              <input
                id="email-active"
                type="checkbox"
                checked={configuration.active}
                onChange={(event) => updateField("active", event.target.checked)}
              />
              Enable this email configuration
            </label>

            <button
              type="button"
              onClick={() => void saveConfiguration()}
              disabled={saving}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "0.45rem",
                padding: "0.75rem",
                borderRadius: "0.65rem",
                border: "none",
                background: "#1e3a5f",
                color: "white",
                fontWeight: 600,
                cursor: saving ? "not-allowed" : "pointer",
                opacity: saving ? 0.7 : 1,
              }}
            >
              {saving ? <Loader2 width="1rem" className="animate-spin" /> : <Save width="1rem" />}
              {saving ? "Saving..." : "Save configuration"}
            </button>

            <p
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.35rem",
                marginTop: "0.75rem",
                fontSize: "0.72rem",
                opacity: 0.65,
              }}
            >
              <Check width="0.85rem" />
              Gmail app passwords are encrypted in Supabase Vault.
            </p>

            <div
              style={{
                marginTop: "1.25rem",
                paddingTop: "1.25rem",
                borderTop: "1px solid rgba(100,100,100,0.18)",
              }}
            >
              <h3 style={{ fontSize: "0.92rem", fontWeight: 700, marginBottom: "0.35rem" }}>
                Test email
              </h3>
              <p style={{ fontSize: "0.72rem", opacity: 0.68, lineHeight: 1.5, marginBottom: "0.8rem" }}>
                Save the configuration first, then send a test message using the Gmail SMTP settings.
              </p>

              <div style={{ marginBottom: "0.75rem" }}>
                <label htmlFor="test-recipient" style={LABEL_STYLE}>Recipient email *</label>
                <input
                  id="test-recipient"
                  type="email"
                  value={testRecipient}
                  onChange={(event) => setTestRecipient(event.target.value)}
                  placeholder="recipient@example.com"
                  style={INPUT_STYLE}
                />
              </div>

              <div style={{ marginBottom: "0.75rem" }}>
                <label htmlFor="test-subject" style={LABEL_STYLE}>Subject</label>
                <input
                  id="test-subject"
                  value={testSubject}
                  onChange={(event) => setTestSubject(event.target.value)}
                  style={INPUT_STYLE}
                />
              </div>

              <div style={{ marginBottom: "0.75rem" }}>
                <label htmlFor="test-message" style={LABEL_STYLE}>Message</label>
                <textarea
                  id="test-message"
                  rows={4}
                  value={testMessage}
                  onChange={(event) => setTestMessage(event.target.value)}
                  style={{ ...INPUT_STYLE, resize: "vertical" }}
                />
              </div>

              <button
                type="button"
                onClick={() => void sendTestEmail()}
                disabled={testing || saving}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.45rem",
                  padding: "0.75rem",
                  borderRadius: "0.65rem",
                  border: "1px solid #1e3a5f",
                  background: "transparent",
                  color: "#1e3a5f",
                  fontWeight: 600,
                  cursor: testing ? "not-allowed" : "pointer",
                  opacity: testing ? 0.7 : 1,
                }}
              >
                {testing ? <Loader2 width="1rem" className="animate-spin" /> : <Send width="1rem" />}
                {testing ? "Sending test..." : "Send test email"}
              </button>

              <div
                role="status"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.45rem",
                  marginTop: "0.75rem",
                  padding: "0.65rem",
                  borderRadius: "0.55rem",
                  background:
                    testStatus.state === "success"
                      ? "rgba(34,197,94,0.1)"
                      : testStatus.state === "error"
                        ? "rgba(239,68,68,0.1)"
                        : "rgba(100,100,100,0.08)",
                  color:
                    testStatus.state === "success"
                      ? "#15803d"
                      : testStatus.state === "error"
                        ? "#b91c1c"
                        : "inherit",
                  fontSize: "0.72rem",
                  lineHeight: 1.45,
                }}
              >
                {testStatus.state === "success" ? (
                  <CheckCircle2 width="1rem" style={{ flexShrink: 0 }} />
                ) : testStatus.state === "error" ? (
                  <AlertCircle width="1rem" style={{ flexShrink: 0 }} />
                ) : (
                  <Mail width="1rem" style={{ flexShrink: 0 }} />
                )}
                <span>
                  <strong>Email status: </strong>
                  {testStatus.message}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}
