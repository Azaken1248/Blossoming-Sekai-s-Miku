const SNOWFLAKE = /^\d{17,20}$/;

export const isSnowflake = (value: string): boolean => SNOWFLAKE.test(value);
