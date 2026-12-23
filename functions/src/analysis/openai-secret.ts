import { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import { NarrativeProviderError } from "./narrative-provider";

// 071-077: OPENAI_API_KEY sırrını ayrı kaynaktan okur; GEMINI_API_KEY sırrına dokunmaz ve emülatörde buluta çıkmaz.
export async function readOpenAiKey(): Promise<string> {
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    const localKey = process.env.OPENAI_API_KEY?.trim();
    if (!localKey) throw new NarrativeProviderError("openai", "not-configured");
    return localKey;
  }
  const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  if (!project || project.startsWith("demo-")) {
    throw new NarrativeProviderError("openai", "not-configured");
  }
  const client = new SecretManagerServiceClient();
  try {
    const [version] = await client.accessSecretVersion(
      { name: `projects/${project}/secrets/OPENAI_API_KEY/versions/latest` },
      { timeout: 5000, retry: null },
    );
    const key = version.payload?.data?.toString().trim();
    if (!key) throw new NarrativeProviderError("openai", "not-configured");
    return key;
  } catch {
    throw new NarrativeProviderError("openai", "not-configured");
  } finally {
    await client.close();
  }
}
