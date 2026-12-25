const handleRequest = require("../server");
const restoreApiPath = require("../lib/vercel-api-path");

module.exports = (request, response) => {
  restoreApiPath(request);
  return handleRequest(request, response);
};
