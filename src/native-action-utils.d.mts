export type NativeActionField = {
  name: string;
  type: string;
  required: boolean;
  enum?: unknown[];
};

export function buildNativeToolArguments(
  fields: NativeActionField[],
  values: Record<string, string | undefined>,
): Record<string, unknown>;
