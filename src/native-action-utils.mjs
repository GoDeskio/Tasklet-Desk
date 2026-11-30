export function buildNativeToolArguments(fields, values) {
  const args = {};
  for (const field of fields) {
    const rawValue = values[field.name];
    const raw = typeof rawValue === 'string' ? rawValue : '';
    if (!raw.trim()) {
      if (field.required) throw new Error(`${field.name} is required.`);
      continue;
    }

    let value;
    if (field.type === 'number' || field.type === 'integer') {
      value = Number(raw);
      if (!Number.isFinite(value)) throw new Error(`${field.name} must be a valid number.`);
      if (field.type === 'integer' && !Number.isInteger(value)) throw new Error(`${field.name} must be a whole number.`);
    } else if (field.type === 'boolean') {
      if (raw !== 'true' && raw !== 'false') throw new Error(`${field.name} must be explicitly set to true or false.`);
      value = raw === 'true';
    } else if (field.type === 'object' || field.type === 'array') {
      try { value = JSON.parse(raw); } catch { throw new Error(`${field.name} must contain valid JSON.`); }
      if (field.type === 'array' && !Array.isArray(value)) throw new Error(`${field.name} must be a JSON array.`);
      if (field.type === 'object' && (!value || typeof value !== 'object' || Array.isArray(value))) throw new Error(`${field.name} must be a JSON object.`);
    } else {
      value = rawValue;
    }

    if (Array.isArray(field.enum) && field.enum.length && !field.enum.some((option) => JSON.stringify(option) === JSON.stringify(value))) {
      throw new Error(`${field.name} must be one of the listed options.`);
    }
    args[field.name] = value;
  }
  return args;
}
