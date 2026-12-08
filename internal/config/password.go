package config

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strings"
)

const passwordEncodingPrefix = "enc:v1:"

const securePasswordPrefix = "enc:v2:"

func encodePassword(path, username, password string) (string, error) {
	if password == "" {
		return "", nil
	}
	if username == "" {
		return "", errors.New("username is required to encode password")
	}
	key, err := passwordKey(path, true)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(password), []byte(username))
	return securePasswordPrefix + base64.StdEncoding.EncodeToString(sealed), nil
}

func decodePassword(path, username, password string) (string, error) {
	if strings.HasPrefix(password, securePasswordPrefix) {
		key, err := passwordKey(path, false)
		if err != nil {
			return "", err
		}
		block, err := aes.NewCipher(key)
		if err != nil {
			return "", err
		}
		gcm, err := cipher.NewGCM(block)
		if err != nil {
			return "", err
		}
		data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(password, securePasswordPrefix))
		if err != nil || len(data) < gcm.NonceSize()+gcm.Overhead() {
			return "", errors.New("invalid encrypted password")
		}
		raw, err := gcm.Open(nil, data[:gcm.NonceSize()], data[gcm.NonceSize():], []byte(username))
		if err != nil {
			return "", errors.New("stored password authentication failed")
		}
		return string(raw), nil
	}
	if !strings.HasPrefix(password, passwordEncodingPrefix) {
		return password, nil
	}
	key := []byte(username)
	if len(key) == 0 {
		return "", errors.New("username is required to decode password")
	}
	encoded, err := hex.DecodeString(strings.TrimPrefix(password, passwordEncodingPrefix))
	if err != nil {
		return "", fmt.Errorf("decode stored password: %w", err)
	}
	return string(xorPassword(encoded, key)), nil
}

func passwordKey(configPath string, create bool) ([]byte, error) {
	path := configPath + ".key"
	if _, err := os.Lstat(path); err == nil {
		if err := protectPrivateFile(path); err != nil {
			return nil, err
		}
		key, err := os.ReadFile(path)
		if err != nil || len(key) != 32 {
			return nil, errors.New("invalid private password key")
		}
		return key, nil
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	if !create {
		return nil, errors.New("private password key is missing; restore it or reconfigure credentials")
	}
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	// Reserve the key exclusively: never overwrite another writer's encryption key.
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if os.IsExist(err) {
		return passwordKey(configPath, false)
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if err := protectPrivateFile(path); err != nil {
		return nil, err
	}
	if _, err := f.Write(key); err != nil {
		return nil, err
	}
	if err := f.Sync(); err != nil {
		return nil, err
	}
	return key, nil
}

func xorPassword(value, key []byte) []byte {
	result := make([]byte, len(value))
	for i, b := range value {
		result[i] = b ^ key[i%len(key)]
	}
	return result
}
