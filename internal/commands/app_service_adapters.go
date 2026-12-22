package commands

import (
	"net/url"

	"hyperbdr-client/internal/client"
)

type commandAPIAdapter struct {
	ctx *context
}

type commandPosterAdapter struct {
	ctx *context
}

type commandSyncAdapter struct {
	commandAPIAdapter
}

func (a commandSyncAdapter) Post(path string, body interface{}) (client.APIResponse, error) {
	return client.PostOnceWithFreshSession(a.ctx.cfg, a.ctx.errOut, path, body)
}

func (a commandAPIAdapter) Get(path string, q url.Values) (client.APIResponse, error) {
	return fetch(a.ctx, path, q)
}

func (a commandAPIAdapter) Post(path string, body interface{}) (client.APIResponse, error) {
	return post(a.ctx, path, body)
}

func (a commandAPIAdapter) Delete(path string, body interface{}) (client.APIResponse, error) {
	return deleteWithBody(a.ctx, path, body)
}

func (a commandPosterAdapter) Post(path string, body interface{}) (client.APIResponse, error) {
	return post(a.ctx, path, body)
}

func (a commandPosterAdapter) Get(path string, q url.Values) (client.APIResponse, error) {
	return fetch(a.ctx, path, q)
}

func (a commandPosterAdapter) Delete(path string, body interface{}) (client.APIResponse, error) {
	return deleteWithBody(a.ctx, path, body)
}
