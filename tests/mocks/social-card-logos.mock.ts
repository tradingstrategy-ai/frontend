import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineMock } from 'vite-plugin-mock-dev-server';

// A 3×3 PNG with an orange centre pixel and transparent edges.
const png = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVR4nGNgQAdvkjT+YwgCADARAnbnZRt9AAAAAElFTkSuQmCC',
	'base64'
);

function sendPng(_req: IncomingMessage, res: ServerResponse) {
	res.statusCode = 200;
	res.setHeader('content-type', 'image/png');
	res.setHeader('content-length', String(png.byteLength));
	res.end(png);
}

export default defineMock([
	{ url: '/api/curators/:slug/light.png', response: sendPng },
	{ url: '/api/vault-protocols/:slug/light.png', response: sendPng },
	{ url: '/api/stablecoin-metadata/:slug/light.png', response: sendPng }
]);
