const SNOWFLAKE = /^\d{17,20}$/;

export const isSnowflake = (value: string): boolean => SNOWFLAKE.test(value);

const OBJECT_ID = /^[0-9a-f]{24}$/;

export const isObjectIdText = (value: string): boolean => OBJECT_ID.test(value);
