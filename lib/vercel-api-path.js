function restoreApiPath(request) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  const apiPath = url.searchParams.get("__apiPath");
  if (apiPath === null) return;

  const segments = apiPath.split("/");
  if (segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment))) return;

  url.pathname = `/api/${segments.map(encodeURIComponent).join("/")}`;
  url.searchParams.delete("__apiPath");
  request.url = `${url.pathname}${url.search}`;
}

module.exports = restoreApiPath;
