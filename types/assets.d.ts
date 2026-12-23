declare module '*.css';
declare module '*.jpg' {
  /** A data: address, put in by the build. */
  const url: string;
  export default url;
}
