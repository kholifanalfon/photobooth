package server

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"time"
)

// EnsureSelfSignedCert creates a self-signed TLS certificate and key if missing.
func EnsureSelfSignedCert(certPath, keyPath, localIP string) error {
	if _, err := os.Stat(certPath); err == nil {
		if _, err := os.Stat(keyPath); err == nil {
			return nil
		}
	}
	return generateSelfSignedCert(certPath, keyPath, localIP)
}

// RegenerateSelfSignedCert backs up any existing certificate/key to *.bak
// and overwrites them with a newly generated self-signed certificate.
func RegenerateSelfSignedCert(certPath, keyPath, localIP string) error {
	if err := backupFileIfExists(certPath); err != nil {
		return fmt.Errorf("backup cert: %w", err)
	}
	if err := backupFileIfExists(keyPath); err != nil {
		return fmt.Errorf("backup key: %w", err)
	}
	return generateSelfSignedCert(certPath, keyPath, localIP)
}

func backupFileIfExists(path string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	return os.WriteFile(path+".bak", data, 0o600)
}

func generateSelfSignedCert(certPath, keyPath, localIP string) error {
	if err := os.MkdirAll(filepath.Dir(certPath), 0o755); err != nil {
		return fmt.Errorf("create cert dir: %w", err)
	}
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return fmt.Errorf("generate ecdsa key: %w", err)
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return fmt.Errorf("generate serial: %w", err)
	}

	ips := []net.IP{net.ParseIP("127.0.0.1")}
	if parsed := net.ParseIP(localIP); parsed != nil {
		ips = append(ips, parsed)
	}
	tpl := &x509.Certificate{
		SerialNumber: serial,
		Subject: pkix.Name{
			CommonName:   "Photobooth Camera Agent",
			Organization: []string{"Photobooth"},
		},
		NotBefore:             time.Now().Add(-1 * time.Hour),
		NotAfter:              time.Now().Add(365 * 24 * time.Hour),
		KeyUsage:              x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		DNSNames:              []string{"localhost"},
		IPAddresses:           ips,
	}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &priv.PublicKey, priv)
	if err != nil {
		return fmt.Errorf("create certificate: %w", err)
	}

	certFile, err := os.Create(certPath)
	if err != nil {
		return fmt.Errorf("create cert file %q: %w", certPath, err)
	}
	if err := pem.Encode(certFile, &pem.Block{Type: "CERTIFICATE", Bytes: der}); err != nil {
		_ = certFile.Close()
		return fmt.Errorf("encode cert pem: %w", err)
	}
	if err := certFile.Close(); err != nil {
		return fmt.Errorf("close cert file: %w", err)
	}

	keyBytes, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		return fmt.Errorf("marshal ec key: %w", err)
	}
	keyFile, err := os.OpenFile(keyPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return fmt.Errorf("create key file %q: %w", keyPath, err)
	}
	if err := pem.Encode(keyFile, &pem.Block{Type: "EC PRIVATE KEY", Bytes: keyBytes}); err != nil {
		_ = keyFile.Close()
		return fmt.Errorf("encode key pem: %w", err)
	}
	if err := keyFile.Close(); err != nil {
		return fmt.Errorf("close key file: %w", err)
	}
	return nil
}
