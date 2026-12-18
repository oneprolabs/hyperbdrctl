package commands

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"runtime"

	appsource "hyperbdr-client/internal/app/source"
)

// This file holds CLI input fields, not the platform's connection envelope.
type sourceCreateInput struct {
	Type        string `json:"type"`
	SynchNodeID string `json:"synch_node_id"`
	AuthURL     string `json:"auth_url"`
	AuthKey     string `json:"auth_key"`
	AuthCert    string `json:"auth_cert"`
	RegionID    string `json:"region_id"`
}

func sourceCreateSpecFromFile(file string) (appsource.CreateSpec, error) {
	fail := func() (appsource.CreateSpec, error) {
		return appsource.CreateSpec{}, fmt.Errorf("cannot read production-site private JSON input; contents were not printed")
	}
	stat, err := os.Lstat(file)
	if err != nil || !stat.Mode().IsRegular() || runtime.GOOS != "windows" && stat.Mode().Perm()&0077 != 0 {
		return fail()
	}
	f, err := os.Open(file)
	if err != nil {
		return fail()
	}
	defer f.Close()
	const maxSize = 8 * 1024 * 1024
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || !os.SameFile(stat, info) || info.Size() > maxSize {
		return fail()
	}
	raw, err := io.ReadAll(io.LimitReader(f, maxSize+1))
	if err != nil || len(raw) > maxSize || len(bytes.TrimSpace(raw)) == 0 || bytes.TrimSpace(raw)[0] != '{' {
		return fail()
	}
	var input sourceCreateInput
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		return fail()
	}
	if err := decoder.Decode(new(interface{})); err != io.EOF {
		return fail()
	}
	return appsource.CreateSpec{
		Type: input.Type, SynchNodeID: input.SynchNodeID, AuthURL: input.AuthURL,
		AuthKey: input.AuthKey, AuthCert: input.AuthCert, RegionID: input.RegionID,
	}, nil
}
